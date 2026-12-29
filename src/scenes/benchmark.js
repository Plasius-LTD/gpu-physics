// The solver and all per-frame work are shared with the interactive session.
// Queue latency includes driver scheduling. Only query timestamps measure GPU time.
const frames = 240,
  warmupFrames = 10,
  ticksPerFrame = 2,
  budgetMs = 5;

function distribution(values) {
  if (values.some((x) => x === null)) return null;
  values.sort((a, b) => a - b);
  const n = values.length,
    rank = (p) => values[Math.ceil(p * n) - 1];
  return {
    median: (values[Math.floor((n - 1) / 2)] + values[Math.floor(n / 2)]) / 2,
    p95: rank(0.95),
    p99: rank(0.99),
    max: values.at(-1),
  };
}
export function summarize(samples) {
  const summary = {};
  for (const key of [
    "encodeSubmitMs",
    "queueMs",
    "mapMs",
    "decodeAuditMs",
    "totalMs",
    "perTickMs",
    "gpuMs",
  ])
    summary[key] = distribution(samples.map((s) => s[key]));
  const slowest = (a, b) => (!a || b.totalMs > a.totalMs ? b : a);
  const worst = samples.reduce(slowest);
  return {
    samples,
    summary,
    worst,
    withinBudget: worst.totalMs < budgetMs,
    worstContact: samples.filter((s) => s.contacts > 0).reduce(slowest, null),
    peakContacts: samples.reduce((a, b) => (b.contacts > a.contacts ? b : a)),
  };
}

// A single deferred resolve keeps timestamp readback out of both modes.
export async function resolveTimestamps(device, querySet, samples) {
  const size = samples.length * 16;
  const resolve = device.createBuffer({
    size,
    usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC,
  });
  let staging;
  try {
    staging = device.createBuffer({
      size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    const encoder = device.createCommandEncoder();
    encoder.resolveQuerySet(querySet, 0, samples.length * 2, resolve, 0);
    encoder.copyBufferToBuffer(resolve, 0, staging, 0, size);
    device.queue.submit([encoder.finish()]);
    await staging.mapAsync(GPUMapMode.READ);
    try {
      const times = new BigUint64Array(staging.getMappedRange());
      samples.forEach((sample, i) => {
        const start = times[2 * i],
          end = times[2 * i + 1];
        sample.gpuMs = end >= start ? Number(end - start) / 1e6 : null;
      });
    } finally {
      staging.unmap();
    }
  } finally {
    staging?.destroy();
    resolve.destroy();
  }
}

function validate(spec, state, previous) {
  const bodies = state.bodies ?? state.balls;
  const positions = bodies.flatMap((b) => b.p.map(Math.fround));
  if (
    !state.dispatches ||
    positions.every((x) => x === 0) ||
    positions.every((x, i) => x === previous[i])
  )
    throw Error("Benchmark readback did not advance");
  const { metrics } = spec.describe(state);
  if (!metrics.finite) throw Error("Non-finite benchmark state");
  const hits = state.bodies
    ? metrics.barrierHits + metrics.floorHits + metrics.pairHits
    : state.pairHits + state.wallHits + state.floorHits;
  return { positions, hits };
}

async function measure(mode, count, conn, spec, warmup, querySet, onProgress) {
  const resident = mode === "resident",
    samples = [];
  const engine = spec.create(conn);
  try {
    let previous = spec.startPositions ?? (spec.start.bodies ?? spec.start.balls).flatMap((b) =>
      b.p.map(Math.fround),
    );
    let hits = 0,
      bytes;
    await conn.device.queue.onSubmittedWorkDone();
    for (let frame = 1; frame <= count; frame++) {
      const index = 2 * ((resident ? 0 : frames) + frame - 1);
      const probe = {
        resident,
        final: frame === count,
        pass: querySet
          ? {
              timestampWrites: {
                querySet,
                beginningOfPassWriteIndex: index,
                endOfPassWriteIndex: index + 1,
              },
            }
          : undefined,
        async submitted() {
          this.encoded = performance.now();
          await conn.device.queue.onSubmittedWorkDone();
          this.completed = performance.now();
        },
      };
      const start = performance.now();
      const [state] = await engine.capture(
        1,
        ticksPerFrame,
        spec.settings,
        probe,
      );
      let contacts = 0;
      if (state) {
        const result = spec.validate ? spec.validate(state) : validate(spec, state, previous);
        contacts = result.hits - hits;
        hits = result.hits;
        previous = result.positions;
      }
      const end = resident ? probe.completed : performance.now();
      if (probe.final) bytes = probe.bytes;
      if (warmup) continue;
      const ticks = frame * ticksPerFrame,
        totalMs = end - start;
      samples.push({
        frame,
        ticks,
        contacts,
        encodeSubmitMs: probe.encoded - start,
        queueMs: probe.completed - probe.encoded,
        mapMs: resident ? 0 : probe.mapped - probe.completed,
        decodeAuditMs: resident ? 0 : end - probe.mapped,
        totalMs,
        perTickMs: totalMs / ticksPerFrame,
        gpuMs: null,
      });
      onProgress?.({ mode, frame, ticks });
    }
    const submitted = engine.workgroups === undefined ? undefined : {
      dispatches: engine.dispatches,
      workgroups: engine.workgroups,
      bodySlots: engine.n,
      bonds: engine.ne,
      capsules: engine.capsuleCount,
    };
    return { samples, bytes, submitted };
  } finally {
    engine.destroy();
  }
}

export async function runBenchmark(id, conn, spec, onProgress) {
  const { device, details: adapter } = conn;
  const timestampQuery = device.features?.has("timestamp-query") ?? false;
  const software =
    adapter.isFallbackAdapter === true ||
    /swiftshader|llvmpipe|lavapipe|software|microsoft basic render/i.test(
      Object.values(adapter).join(" "),
    );
  const querySet = timestampQuery
    ? device.createQuerySet({ type: "timestamp", count: frames * 4 })
    : null;
  try {
    const results = [];
    for (const mode of ["resident", "readback"]) {
      await measure(mode, warmupFrames, conn, spec, true, null);
      results.push(
        await measure(mode, frames, conn, spec, false, querySet, onProgress),
      );
    }
    const [resident, readback] = results;
    if (
      !resident.bytes?.length ||
      resident.bytes.length !== readback.bytes?.length ||
      !resident.bytes.every((b, i) => b === readback.bytes[i])
    )
      throw Error("Resident and readback final states differ");
    spec.recordFinal?.(resident.bytes);
    // Resident state stays on-device. Attribute hit deltas from the matched replay.
    resident.samples.forEach((s, i) => {
      s.contacts = readback.samples[i].contacts;
    });
    if (querySet)
      await resolveTimestamps(device, querySet, [
        ...resident.samples,
        ...readback.samples,
      ]);
    return {
      id,
      adapter,
      software,
      timestampQuery,
      stateMatch: true,
      ...(resident.submitted && {submitted: resident.submitted}),
      frames,
      warmupFrames,
      ticksPerFrame,
      budgetMs,
      resident: summarize(resident.samples),
      readback: summarize(readback.samples),
    };
  } finally {
    querySet?.destroy();
  }
}
