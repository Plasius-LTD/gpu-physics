import assert from "node:assert/strict";
import test from "node:test";
import { benchmarkPhysicsScene } from "../src/scenes.js";
import { summarize, runBenchmark } from "../src/scenes/benchmark.js";

test("benchmark bounds and timestamp-free nearest rank statistics", async () => {
  await assert.rejects(benchmarkPhysicsScene("bad"), RangeError);
  const samples = Array.from({ length: 240 }, (_, i) => ({
    frame: i + 1,
    totalMs: (i + 1) / 48,
    gpuMs: null,
    contacts: i === 3 ? 4 : i === 7 ? 1 : 0,
  }));
  const mode = summarize(samples);
  assert.deepEqual(mode.summary.totalMs, {
    median: (120 / 48 + 121 / 48) / 2,
    p95: 228 / 48,
    p99: 238 / 48,
    max: 5,
  });
  assert.equal(mode.summary.gpuMs, null);
  assert.equal(mode.withinBudget, false);
  assert.equal(mode.worst.frame, 240);
  assert.equal(mode.worstContact.frame, 8);
  assert.equal(mode.peakContacts.frame, 4);
});

// Exercise the measurement protocol with labelled records only. The installed
// WebGPU test separately verifies the real solver, contacts and timings.
function fixture({ freeze = false, mismatch = false } = {}) {
  const stats = { created: 0, destroyed: 0, reads: 0, waits: 0 };
  const conn = {
    details: { architecture: "swiftshader" },
    device: {
      queue: {
        async onSubmittedWorkDone() {
          stats.waits++;
        },
      },
    },
  };
  const spec = {
    start: { balls: [{ p: [1, 0, 0] }] },
    describe() {
      return { metrics: { finite: true } };
    },
    create() {
      stats.created++;
      let frame = 0;
      return {
        async capture(count, ticks, settings, probe) {
          assert.equal(count, 1);
          assert.equal(ticks, 2);
          frame++;
          await probe.submitted();
          if (probe.resident && !probe.final) return [];
          stats.reads++;
          probe.mapped = performance.now();
          if (probe.final) probe.bytes = Uint8Array.of(frame, mismatch && probe.resident ? 1 : 0);
          return [
            {
              dispatches: frame,
              balls: [{ p: [freeze ? 1 : frame + 1, 0, 0] }],
              pairHits: frame,
              wallHits: 0,
              floorHits: 0,
            },
          ];
        },
        destroy() {
          stats.destroyed++;
        },
      };
    },
  };
  return { conn, spec, stats };
}

test("two independent measured runs, warmups, zero per-frame resident maps and paired contacts", async () => {
  const { conn, spec, stats } = fixture();
  const progress = [];
  const result = await runBenchmark("closed", conn, spec, (s) => progress.push(s));
  assert.equal(result.software, true);
  assert.equal(result.timestampQuery, false);
  assert.equal(result.stateMatch, true);
  assert.deepEqual(stats, { created: 4, destroyed: 4, reads: 252, waits: 504 });
  assert.equal(progress.length, 480);
  assert.deepEqual(progress.at(-1), {
    mode: "readback",
    frame: 240,
    ticks: 480,
  });
  assert.equal(result.resident.summary.gpuMs, null);
  assert.equal(result.resident.samples.length, 240);
  assert.ok(
    result.resident.samples.every(
      (s) => s.mapMs === 0 && s.decodeAuditMs === 0 && s.contacts === 1,
    ),
  );
  assert.ok(result.readback.samples.every((s) => s.perTickMs === s.totalMs / 2));
});
test("frozen and mismatched runs never return a qualification", async () => {
  for (const [options, error] of [
    [{ freeze: true }, /did not advance/],
    [{ mismatch: true }, /differ/],
  ]) {
    const { conn, spec, stats } = fixture(options);
    await assert.rejects(runBenchmark("closed", conn, spec), error);
    assert.equal(stats.created, stats.destroyed);
  }
});

test("timestamps use one deferred resolve and release query resources", async (t) => {
  const { conn, spec, stats } = fixture();
  const { device } = conn;
  for (const key of ["GPUBufferUsage", "GPUMapMode"]) {
    const old = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {
      value: {
        QUERY_RESOLVE: 1,
        COPY_SRC: 2,
        MAP_READ: 4,
        COPY_DST: 8,
        READ: 1,
      },
      configurable: true,
    });
    t.after(() => {
      if (old) Object.defineProperty(globalThis, key, old);
      else delete globalThis[key];
    });
  }
  let destroyed = 0,
    resolves = 0;
  const destroy = () => {
    destroyed++;
  };
  device.features = new Set(["timestamp-query"]);
  device.createQuerySet = ({ count }) => {
    assert.equal(count, 960);
    return { destroy };
  };
  device.createBuffer = ({ size }) => ({
    destroy,
    async mapAsync() {},
    unmap() {},
    getMappedRange() {
      return BigUint64Array.from({ length: size / 8 }, (_, i) => BigInt(i * 500000)).buffer;
    },
  });
  device.createCommandEncoder = () => ({
    resolveQuerySet(_, offset, count) {
      assert.equal(stats.destroyed, 4);
      assert.equal(offset, 0);
      assert.equal(count, 960);
      resolves++;
    },
    copyBufferToBuffer() {},
    finish() {},
  });
  device.queue.submit = () => {};
  const result = await runBenchmark("closed", conn, spec);
  assert.equal(result.resident.summary.gpuMs.median, 0.5);
  assert.equal(result.readback.summary.gpuMs.max, 0.5);
  assert.equal(destroyed, 3);
  assert.equal(resolves, 1);
});

test("island benchmark bounds the scale and exposes a full-work reference", async () => {
  const { benchmarkVoxelIslands } = await import("../src/scenes.js");
  for (const input of [
    { cells: 63 },
    { cells: 65 },
    { cells: 8192 },
    { loadedFraction: -1 },
    { loadedFraction: NaN },
    { reference: 1 },
  ]) {
    await assert.rejects(benchmarkVoxelIslands(input), RangeError);
  }
});

test("a balanced compression must register two local loads even at zero translation error", async () => {
  const { inspectBars } = await import("../src/scenes/islands.js");
  const raw = new Float32Array(80);
  raw[0] = raw[40] = 10 / 1024;
  raw[1] = raw[41] = 10;
  raw[2] = 0.01;
  raw[3] = 2;
  raw[4] = 0.02;
  raw[8] = 0.01;
  raw[38] = -0.01;
  assert.throws(() => inspectBars(raw, 10, 2, 1, false), /opposing/);
  raw[6] = raw[7] = 2;
  const report = inspectBars(raw, 10, 2, 1, false);
  assert.equal(report.contacts, 4);
  assert.equal(report.workgroups, 12);
  assert.equal(report.refinedCellTicks, 32);
  assert.equal(report.bondProjections, 480);
  raw[48] = 0.01;
  assert.throws(() => inspectBars(raw, 10, 2, 1, false), /Unloaded/);
  raw[48] = NaN;
  assert.throws(() => inspectBars(raw, 10, 2, 1, false), /Invalid/);
});
