// Specialize the existing local-index cabin kernels. WGSL computes the
// outer array strides, so every helper (including birth and the torque
// journal) uses the same replica selected by the workgroup y coordinate.
// Only storage is banked. Private and workgroup variables are already local.
export function gridShader(code, mesh) {
  const layout = {
    state: ["State", mesh.cells.length],
    response: ["Response", mesh.edges],
    pose: ["vec4f", 1],
    balls: ["Ball", 2 + (mesh.rack?.count ?? 0)],
    ledger: [
      "vec2f",
      124 + (mesh.rack ? 32 * mesh.rack.count + mesh.rack.count + 2 : 0),
    ],
  };
  for (const [name, [type, n]] of Object.entries(layout)) {
    const declaration = name + ":array<" + type + ">;";
    if (!code.includes(declaration))
      throw Error("Missing grid storage " + name);
    code = code
      .replace(declaration, name + ":array<array<" + type + "," + n + ">>;")
      .replaceAll(name + "[", name + "[replica][");
  }
  if (mesh.partitioned) {
    if (!code.includes("transfer:Transfers;"))
      throw Error("Missing grid transfers");
    code = code
      .replace("transfer:Transfers;", "transfer:array<Transfers>;")
      .replaceAll("transfer.", "transfer[replica].");
  }
  return "var<private> replica:u32;\n" + code;
}

// Copies are packed by storage binding to avoid encoding readbacks per
// replica. Reassemble one ordinary per-cabin readback layout per parity.
// In the isolation control odd lanes keep their parent. Compare within
// each parity before independently auditing the two physical outcomes.
export function gridReadback(bytes, read, count, size, ticks, mixed) {
  const lanes = mixed ? 2 : 1;
  const rows = Array.from({ length: lanes }, () => new Uint8Array(size));
  let base = 0,
    offset = 0;
  for (const buffer of read) {
    const width = buffer.size / count;
    if (!Number.isInteger(width)) throw Error("Invalid grid stride");
    for (let i = 0; i < count; i++) {
      const start = base + i * width;
      const src = bytes.subarray(start, start + width);
      const row = rows[i % lanes];
      if (i < lanes) row.set(src, offset);
      else if (!src.every((v, k) => row[offset + k] === v))
        throw Error("Replica " + i + " diverged at tick " + ticks);
    }
    offset += width;
    base += buffer.size;
  }
  if (base !== bytes.length || offset !== size)
    throw Error("Invalid grid layout");
  return rows;
}
