// Identical inventory in the ordered reference and compact WGSL build.
// Same-car cells cannot repel each other. Their only positive contact
// is with the middle of the joint capsule.
export async function checkLimbQueue({ GPUCrash, connect, body }) {
  const conn = await connect();
  const rows = [];
  try {
    for (const count of [1, 191, 192, 193, 256]) {
      const particles = [
        body([0, 1, -0.45], [0, 0, 0], 0.05, 1, 2),
        body([0, 1, 0.45], [0, 0, 0], 0.05, 1, 2),
        ...Array.from({ length: count }, () => body([0.18, 1, 0], [0, 0, 0], 0.12, 3, 1, 0.05, 1)),
      ];
      const bonds = [{ a: 0, b: 1, rest: 0.9, k: 0.995, kind: 0, limit: 0, capsuleRadius: 0.1 }];
      const solver = new GPUCrash(conn, { particles, bonds });
      try {
        const state = await solver.run(1, { gravity: 0, barrier: false });
        const v = state.bodies[2].v[0];
        if (!(
          v > 0 &&
          state.bodies[0].v[0] < 0 &&
          state.bodies.slice(2).every((b) => b.v[0] === v)
        ))
          throw Error("Lost or asymmetric contact at " + count);
        rows.push({ count, endpoint: state.bodies[0].v[0], voxel: v });
      } finally {
        solver.destroy();
      }
    }
    return rows;
  } finally {
    conn.device.destroy();
  }
}
