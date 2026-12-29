import { octantSurface } from "./strike-check.js";
// Record an independent mapped run. Splitting selected frames into timed
// passes is invasive, so these timings never enter the resident benchmark.
const sampled = new Set([
  2, 4, 10, 19, 24, 32, 39, 46, 49, 50, 51, 52, 53, 54, 56, 59, 61, 62, 70, 80,
  100, 120, 160, 200, 240,
]);
export async function recordCabin(
  { device, details: adapter },
  mesh,
  run,
  reference,
  profile,
  hash,
  observe,
) {
  const {
    cells,
    edges,
    balls,
    rig: { cabin: c },
  } = mesh;
  const offsets = Array.from({ length: balls.length / 32 }, (_, i) => i * 32);
  const bodies = cells.map(({ r, material }, i) => ({
    ...(mesh.rack
      ? {
          id: cells[i].id,
          object:
            i >= c.first
              ? "child-" + cells[i].id
              : cells[i].group === 3
                ? "panel-" + cells[i].panel
                : cells[i].group === 2
                  ? "passenger"
                  : "vehicle",
        }
      : {}),
    ...(c.strike && i >= c.first
      ? { surface: octantSurface(i - c.first, r), id: cells[i].id }
      : {}),
    r,
    material: material ?? "shell",
    kind: c.wheels.includes(i)
      ? "wheel"
      : i >= c.first
        ? "child"
        : i >= c.start && i < c.start + 15
          ? "passenger"
          : "shell",
  }));
  for (const j of offsets)
    bodies.push({
      r: balls[j + 3],
      kind: "sphere",
      material: j >= 64 ? "rack" : "loose",
      ...(mesh.rack ? { id: 1000 + j / 32, object: "ball-" + j / 32 } : {}),
    });
  const frames = [],
    stages = [];
  // Per-cell cumulative normal impulse is in the mapped state. Keep only
  // the strongest new platen strike per frame, at the sampled wall face.
  const platen = [], previous = new Float32Array(cells.length);
  function record(data, row) {
    const base = cells.length * 32 + edges * 8,
      shift = data?.[base + 1] ?? 0;
    const xyz = cells.map(({ p }, i) => {
      if ((i === c.parent && row?.children) || (i >= c.first && !row?.children))
        return null;
      return p.map(
        (x, k) => x + (data?.[i * 32 + k] ?? 0) + (k === 0 ? shift : 0),
      );
    });
    const rotation = c.wheels.map((i) =>
      data ? Array.from(data.subarray(i * 32 + 21, i * 32 + 25)) : [0, 0, 0, 1],
    );
    for (const j of offsets) {
      const a = data ? base + 4 + j : j,
        src = data ?? balls;
      xyz.push(Array.from(src.subarray(a, a + 3)));
      rotation.push(Array.from(src.subarray(a + 12, a + 16)));
    }
    if (mesh.rack && data) {
      let best;
      for(let i=0;i<cells.length;i++){
        const total=data[i*32+8], impulse=total-previous[i];
        previous[i]=total;
        if(xyz[i] && impulse > (best?.impulse ?? 0.05))
          best={frame:frames.length,body:cells[i].id,position:[mesh.wall,xyz[i][1],xyz[i][2]],normal:[-1,0,0],impulse};
      }
      if(best) platen.push(best);
    }
    frames.push({ xyz, rotation, row: row ?? null });
  }
  record();
  const software =
    adapter.isFallbackAdapter === true ||
    /swiftshader|software|llvmpipe|lavapipe|microsoft basic render/i.test(
      Object.values(adapter).join(" "),
    );
  const timing =
    profile &&
    !software &&
    adapter.isFallbackAdapter === false &&
    device.features.has("timestamp-query");
  let queries, buffer, read, stateSha256;
  try {
    if (timing) {
      queries = device.createQuerySet({ type: "timestamp", count: 194 });
      buffer = device.createBuffer({
        size: 1552,
        usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
      });
      read = device.createBuffer({
        size: 1552,
        usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ,
      });
    }
    for (let frame = 1; frame <= 240; frame++) {
      const labels = [],
        work = {};
      const probe = {
        record,
        observe,
        pass: {},
        resident: false,
        final: frame === 240,
        submitted: () => device.queue.onSubmittedWorkDone(),
      };
      if (profile && sampled.has(frame))
        probe.stage = (name, groups) => {
          const index = labels.length * 2;
          labels.push(name);
          const w = (work[name] ??= {
            dispatches: 0,
            groups: 0,
            gpuMs: timing ? 0 : null,
          });
          w.dispatches++;
          w.groups += groups;
          return timing
            ? {
                timestampWrites: {
                  querySet: queries,
                  beginningOfPassWriteIndex: index,
                  endOfPassWriteIndex: index + 1,
                },
              }
            : {};
        };
      await run.capture(1, 2, {}, probe);
      if (labels.length) {
        if (timing) {
          const enc = device.createCommandEncoder(),
            size = labels.length * 16;
          enc.resolveQuerySet(queries, 0, labels.length * 2, buffer, 0);
          enc.copyBufferToBuffer(buffer, 0, read, 0, size);
          device.queue.submit([enc.finish()]);
          await read.mapAsync(GPUMapMode.READ);
          try {
            const t = new BigUint64Array(read.getMappedRange());
            labels.forEach((name, i) => {
              const dt = t[2 * i + 1] - t[2 * i];
              if (dt < 0n) throw Error("Invalid GPU clock");
              work[name].gpuMs += Number(dt) / 1e6;
            });
          } finally {
            read.unmap();
          }
        }
        const row = frames[frame].row,
          prior = frames[frame - 1].row;
        const delta = (k) => row[k] - (prior?.[k] ?? 0);
        stages.push({
          frame,
          work,
          contacts: delta("contacts"),
          candidateVisits: delta("candidateVisits"),
          projections: delta("projections"),
          childHits: delta("childHits"),
          capsuleHits: delta("capsuleHits"),
        });
      }
      if (probe.final) stateSha256 = await hash(probe.bytes);
    }
    return {
      adapter,
      software,
      reference,
      unconstrained: c.unconstrained,
      mode: c.mode,
      split: c.split,
      hz: 60,
      wall: mesh.wall,
      ...(mesh.rack ? {platen} : {}),
      bodies,
      capsules: c.capsules,
      rotating: [...c.wheels, ...offsets.map((j) => cells.length + j / 32)],
      frames,
      stages,
      stateSha256,
    };
  } finally {
    queries?.destroy();
    buffer?.destroy();
    read?.destroy();
  }
}

// Compare raw bits, including signed zero, after removing work counters only.
export function firstCabinDelta(a, b, n, e) {
  if (a.length !== b.length) throw Error("Different topology");
  const x = new Uint32Array(a.buffer, a.byteOffset, a.length),
    y = new Uint32Array(b.buffer, b.byteOffset, b.length);
  let offset = 0;
  for (const [region, count, size] of [
    ["cell", n, 32],
    ["bond", e, 8],
    ["carrier", 1, 4],
    ["sphere", 2, 32],
    ["journal", 124, 2],
  ]) {
    for (let j = 0; j < count * size; j++) {
      const i = j + offset;
      if (x[i] !== y[i])
        return {
          region,
          index: Math.floor(j / size),
          field: j % size,
          left: a[i],
          right: b[i],
          leftBits: x[i],
          rightBits: y[i],
        };
    }
    offset += count * size;
  }
  return null;
}
