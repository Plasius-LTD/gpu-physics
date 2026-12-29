import { materialYard, materialShader, yardInput } from "./material-yard.js";
import { requestSceneDevice } from "./crash-gpu.js";

const dot = (x, y) => x.reduce((s, v, i) => s + v * y[i], 0);
const cross = ([a, b, c], [x, y, z]) => [
  b * z - c * y,
  c * x - a * z,
  a * y - b * x,
];
function rotated(x, n, t) {
  const c = Math.cos(t),
    s = Math.sin(t),
    v = cross(n, x);
  return x.map((p, i) => c * p + s * v[i] + (1 - c) * dot(x, n) * n[i]);
}

// Rotate the free vehicle, optionally perturb one corner, and superpose
// translation and instantaneous spin. All velocities are in world space.
export function trussCase(m, axis, degrees, load = 0) {
  const n = axis.map((v) => v / Math.hypot(...axis));
  const { state, links } = yardInput(m);
  const pos = [],
    vel = [];
  for (let i = 0; i < m.deck; i++) {
    const q = m.parts[i].p.map(
      (x, j) => x + [3, -1, 0][j] + (i === 0 && j === 0 ? load : 0),
    );
    const p = rotated(q, n, (degrees * Math.PI) / 180);
    const v = cross(n, p).map((x, j) => x * 2 + [1, 2, -1][j]);
    pos.push(p);
    vel.push(v);
    state.set(p, i * 20);
    state.set(v, i * 20 + 4);
  }
  const forces = pos.map(() => [0, 0, 0]);
  let energy = 0,
    peakStrain = 0;
  for (const e of m.edges) {
    if (e.a >= m.deck || e.b >= m.deck) continue;
    if (e.shear) throw Error("Noncentral link");
    const d = pos[e.b].map((x, j) => x - pos[e.a][j]),
      l = Math.hypot(...d),
      r = Math.hypot(...e.d);
    const speed =
      dot(
        d,
        vel[e.b].map((x, j) => x - vel[e.a][j]),
      ) / l;
    energy += 0.5 * e.k * (l - r) ** 2;
    peakStrain = Math.max(peakStrain, Math.abs(l - r) / r);
    for (let j = 0; j < 3; j++) {
      const f = (d[j] * (e.k * (l - r) + e.damping * speed)) / l;
      forces[e.a][j] += f;
      forces[e.b][j] -= f;
    }
  }
  return {
    state,
    links,
    pos,
    forces,
    energy,
    peakStrain,
    ...balance(pos, forces),
  };
}
function balance(pos, forces) {
  const sum = [0, 0, 0],
    torque = [0, 0, 0];
  let peak = 0;
  for (const [i, f] of forces.entries()) {
    const t = cross(pos[i], f);
    peak = Math.max(peak, Math.hypot(...f));
    f.forEach((v, j) => {
      sum[j] += v;
      torque[j] += t[j];
    });
  }
  return { net: Math.hypot(...sum), torque: Math.hypot(...torque), peak };
}

// Isolate the production evaluate kernel. No contacts, gravity, advancement
// or neck angle motor in this structural-only experiment.
export async function verifyYardTruss() {
  const m = materialYard(12, false, true, false, "truss");
  const { device: d, details: adapter } = await requestSceneDevice(false);
  const B = globalThis.GPUBufferUsage;
  try {
    const { state, links } = yardInput(m),
      n = m.parts.length;
    const sizes = [
      state.byteLength,
      links.byteLength,
      n * 48,
      (1024 + n) * 4,
      128,
    ];
    const buffers = sizes.map((size) =>
      d.createBuffer({ size, usage: B.STORAGE | B.COPY_SRC | B.COPY_DST }),
    );
    const layout = d.createBindGroupLayout({
      entries: buffers.map((_, binding) => ({
        binding,
        visibility: globalThis.GPUShaderStage.COMPUTE,
        buffer: { type: "storage" },
      })),
    });
    const group = d.createBindGroup({
      layout,
      entries: buffers.map((buffer, binding) => ({
        binding,
        resource: { buffer },
      })),
    });
    const module = d.createShaderModule({
      code: materialShader({ ...m, probe: "springs" }, true),
    });
    const pipe = await d.createComputePipelineAsync({
      layout: d.createPipelineLayout({ bindGroupLayouts: [layout] }),
      compute: { module, entryPoint: "evaluate" },
    });
    const read = d.createBuffer({
      size: sizes[1] + sizes[2],
      usage: B.MAP_READ | B.COPY_DST,
    });
    const samples = [];
    for (const [axis, degrees] of [
      [[1, 0, 0], 37],
      [[0, 1, 0], 90],
      [[0, 0, 1], 180],
      [[1, -2, 3], 117],
    ]) {
      for (const load of [0, 0.002]) {
        const input = trussCase(m, axis, degrees, load);
        buffers.forEach((buf, i) =>
          d.queue.writeBuffer(
            buf,
            0,
            i === 0
              ? input.state
              : i === 1
                ? input.links
                : new Uint8Array(sizes[i]),
          ),
        );
        const enc = d.createCommandEncoder(),
          pass = enc.beginComputePass();
        pass.setPipeline(pipe);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(Math.ceil(Math.max(n, m.edges.length) / 128));
        pass.end();
        enc.copyBufferToBuffer(buffers[1], 0, read, 0, sizes[1]);
        enc.copyBufferToBuffer(buffers[2], 0, read, sizes[1], sizes[2]);
        d.queue.submit([enc.finish()]);
        await read.mapAsync(globalThis.GPUMapMode.READ);
        const raw = read.getMappedRange().slice();
        read.unmap();
        const log = new Float32Array(raw),
          sums = new Int32Array(raw, sizes[1]);
        let energy = 0,
          strain = 0;
        for (const [i, e] of m.edges.entries())
          if (e.a < m.deck) {
            if (log[i * 16 + 12] !== 0)
              throw Error("Spurious yielding or failure");
            energy += log[i * 16 + 15];
            strain = Math.max(strain, log[i * 16 + 13]);
          }
        const forces = input.pos.map((_, i) =>
          [0, 1, 2].map((j) => (sums[12 * i + j] * 1920) / 65536),
        );
        const r = balance(input.pos, forces);
        const error = Math.max(
          ...forces.map((f, i) =>
            Math.hypot(...f.map((v, j) => v - input.forces[i][j])),
          ),
        );
        const row = { axis, degrees, load, energy, strain, error, ...r };
        samples.push(row);
        if (!(
          r.net === 0 &&
          r.torque < 0.5 &&
          error < 1 &&
          Math.abs(energy - input.energy) < 0.001 &&
          (load
            ? r.peak > 100 && energy > 0.1
            : energy < 0.00001 && strain < 0.00001 && r.peak < 1)
        ))
          throw Error("Structural balance " + JSON.stringify(row));
      }
    }
    return { adapter, samples };
  } finally {
    d.destroy();
  }
}
