/** Portable CPU collision queries. No scheduling, ambient state or renderer. */
export const collisionLimits = Object.freeze({
  maxCoordinate: 1_000_000,
  maxVelocity: 100_000,
  maxAcceleration: 1_000_000,
  maxStepSeconds: 0.25,
  contactTolerance: 1e-8,
});
const EPSILON = collisionLimits.contactTolerance;

function number(value, limit, label, minimum = -limit) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < minimum || value > limit) {
    throw new RangeError(`${label} must be finite and within [${minimum}, ${limit}].`);
  }
  return value;
}
function vector(value, limit, label) {
  if (!Array.isArray(value) || value.length !== 3) throw new TypeError(`${label} must be a three-component array.`);
  for (let i = 0; i < 3; i++) number(value[i], limit, `${label}[${i}]`);
  return value;
}
function record(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new TypeError(`${label} must be a shape or state object.`);
}
function sphere(value) {
  record(value, "sphere");
  vector(value.center, collisionLimits.maxCoordinate, "sphere.center");
  number(value.radius, collisionLimits.maxCoordinate, "sphere.radius", 0);
}
function box(value) {
  record(value, "box");
  vector(value.min, collisionLimits.maxCoordinate, "box.min");
  vector(value.max, collisionLimits.maxCoordinate, "box.max");
  if (value.min.some((x, i) => x > value.max[i])) throw new RangeError("box.min must not exceed box.max.");
}
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const at = (start, displacement, time) => start.map((x, i) => x + displacement[i] * time);
const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
const centerOf = (value) => value.min.map((x, i) => (x + value.max[i]) / 2);
function path(start, displacement) {
  vector(displacement, collisionLimits.maxCoordinate, "displacement");
  vector(at(start, displacement, 1), collisionLimits.maxCoordinate, "path endpoint");
}

function spheresContact(a, b) {
  const offset = a.center.map((x, i) => x - b.center[i]);
  const distance = Math.sqrt(dot(offset, offset));
  const radius = a.radius + b.radius;
  if (distance > radius + EPSILON) return null;
  const normal = distance > 0 ? offset.map(x => x / distance) : [1, 0, 0];
  return { normal, point: b.center.map((x, i) => x + normal[i] * b.radius), penetration: Math.max(0, radius - distance) };
}

function sphereBoxContact(a, b) {
  const point = a.center.map((x, i) => clamp(x, b.min[i], b.max[i]));
  const offset = a.center.map((x, i) => x - point[i]);
  const distance = Math.sqrt(dot(offset, offset));
  if (distance > a.radius + EPSILON) return null;
  if (distance > 0) return { point, normal: offset.map(x => x / distance), penetration: Math.max(0, a.radius - distance) };

  // Inside the box: choose the nearest exit face; strict comparison fixes ties.
  let depth = Infinity, axis = 0, direction = -1;
  for (let i = 0; i < 3; i++) {
    const lower = a.center[i] - b.min[i], upper = b.max[i] - a.center[i];
    if (lower < depth) { depth = lower; axis = i; direction = -1; }
    if (upper < depth) { depth = upper; axis = i; direction = 1; }
  }
  const normal = [0, 0, 0]; normal[axis] = direction;
  point[axis] = direction < 0 ? b.min[axis] : b.max[axis];
  return { point, normal, penetration: a.radius + depth };
}

function boxesContact(a, b) {
  if (a.min.some((x, i) => x > b.max[i] + EPSILON || a.max[i] < b.min[i] - EPSILON)) return null;
  let depth = Infinity, axis = 0, direction = -1;
  for (let i = 0; i < 3; i++) {
    const lower = a.max[i] - b.min[i], upper = b.max[i] - a.min[i];
    if (lower < depth) { depth = lower; axis = i; direction = -1; }
    if (upper < depth) { depth = upper; axis = i; direction = 1; }
  }
  const normal = [0, 0, 0]; normal[axis] = direction;
  const point = centerOf(a).map((x, i) => clamp(x, b.min[i], b.max[i]));
  point[axis] = direction < 0 ? b.min[axis] : b.max[axis];
  return { normal, point, penetration: Math.max(0, depth) };
}

/** Contact normal points from b toward a; touching counts as contact. */
export function intersectSpheres(a, b) { sphere(a); sphere(b); return spheresContact(a, b); }
export function intersectSphereAabb(a, b) { sphere(a); box(b); return sphereBoxContact(a, b); }
export function intersectAabbs(a, b) { box(a); box(b); return boxesContact(a, b); }

// Solve distance²(t) = radius² around closest approach, avoiding subtraction of
// huge quadratic coefficients when the path is long relative to the radius.
function firstContact(offset, velocity, radius, maximum) {
  const radiusSquared = radius * radius;
  if (dot(offset, offset) <= radiusSquared) return 0;
  const speedSquared = dot(velocity, velocity);
  if (speedSquared === 0) return null;
  const closestTime = -dot(offset, velocity) / speedSquared;
  if (closestTime < 0) return null;
  const closestOffset = at(offset, velocity, closestTime);
  const distanceSquared = dot(closestOffset, closestOffset);
  const remainder = radiusSquared - distanceSquared;
  const roundoff = Number.EPSILON * 8 * (radiusSquared + distanceSquared);
  if (remainder < -roundoff) return null;
  const time = closestTime - Math.sqrt(Math.max(0, remainder) / speedSquared);
  return time < -1e-12 || time > maximum + 1e-12 ? null : clamp(time, 0, maximum);
}
const hit = (contact, time, position, startsInContact) => ({ ...contact, time, position, startsInContact });

/** Sweep a moving sphere over displacement against a stationary sphere. */
export function sweepSphere(moving, displacement, target) {
  sphere(moving); sphere(target); path(moving.center, displacement);
  const initial = spheresContact(moving, target);
  if (initial) return hit(initial, 0, [...moving.center], true);
  const offset = moving.center.map((x, i) => x - target.center[i]);
  const radius = moving.radius + target.radius;
  const time = firstContact(offset, displacement, radius, 1);
  if (time === null) return null;
  const position = at(moving.center, displacement, time);
  const contact = spheresContact({ center: position, radius: moving.radius }, target);
  return contact ? hit(contact, time, position, false) : null;
}

function sweepRoundedBox(moving, displacement, target) {
  const initial = sphereBoxContact(moving, target);
  if (initial) return hit(initial, 0, [...moving.center], true);
  const boundaries = [0, 1];
  for (let axis = 0; axis < 3; axis++) {
    if (displacement[axis] === 0) continue;
    for (const plane of [target.min[axis], target.max[axis]]) {
      const time = (plane - moving.center[axis]) / displacement[axis];
      if (time > 0 && time < 1) boundaries.push(time);
    }
  }
  boundaries.sort((a, b) => a - b);
  for (let segment = 0; segment < boundaries.length - 1; segment++) {
    const start = boundaries[segment], end = boundaries[segment + 1];
    if (end === start) continue;
    const midpoint = at(moving.center, displacement, (start + end) / 2);
    const origin = at(moving.center, displacement, start);
    const offset = [0, 0, 0], velocity = [0, 0, 0];
    for (let axis = 0; axis < 3; axis++) {
      const value = midpoint[axis];
      if (value >= target.min[axis] && value <= target.max[axis]) continue;
      const plane = value < target.min[axis] ? target.min[axis] : target.max[axis];
      offset[axis] = origin[axis] - plane; velocity[axis] = displacement[axis];
    }
    const localTime = firstContact(offset, velocity, moving.radius, end - start);
    if (localTime === null) continue;
    const time = start + localTime, position = at(moving.center, displacement, time);
    const contact = sphereBoxContact({ center: position, radius: moving.radius }, target);
    if (contact) return hit(contact, time, position, false);
  }
  return null;
}

/** Exact rounded-box sweep, including face, edge and corner contacts. */
export function sweepSphereAabb(moving, displacement, target) {
  sphere(moving); box(target); path(moving.center, displacement);
  return sweepRoundedBox(moving, displacement, target);
}

/** Sweep an axis-aligned box; the result position is its centre at contact. */
export function sweepAabb(moving, displacement, target) {
  box(moving); box(target); path(moving.min, displacement); path(moving.max, displacement);
  const center = centerOf(moving), initial = boxesContact(moving, target);
  if (initial) return hit(initial, 0, center, true);
  const half = moving.min.map((x, i) => (moving.max[i] - x) / 2);
  const expanded = { min: target.min.map((x, i) => x - half[i]), max: target.max.map((x, i) => x + half[i]) };
  const result = sweepRoundedBox({ center, radius: 0 }, displacement, expanded);
  if (!result) return null;
  result.point = result.position.map((x, i) => clamp(x - result.normal[i] * half[i], target.min[i], target.max[i]));
  return result;
}

/** One semi-implicit Euler step. Hosts supply a fixed dt and resolve contacts. */
export function integrateKinematic(state, acceleration, deltaSeconds) {
  record(state, "state");
  vector(state.position, collisionLimits.maxCoordinate, "position");
  vector(state.velocity, collisionLimits.maxVelocity, "velocity");
  vector(acceleration, collisionLimits.maxAcceleration, "acceleration");
  number(deltaSeconds, collisionLimits.maxStepSeconds, "deltaSeconds", 0);
  const velocity = at(state.velocity, acceleration, deltaSeconds);
  const position = at(state.position, velocity, deltaSeconds);
  vector(velocity, collisionLimits.maxVelocity, "next velocity");
  vector(position, collisionLimits.maxCoordinate, "next position");
  return { position, velocity };
}

const CHARACTER_TILE_LIMIT = 256;
const CHARACTER_COLLIDER_LIMIT = 4096;

/**
 * First fixed-step upright capsule reference for streamed world traversal.
 * The host supplies authoritative, complete collision columns, not visual
 * geometry. No renderer, clock, retrieval, or world generation is involved.
 * @param {import("./collision.js").CharacterControllerConfig} config
 * @param {import("./collision.js").CollisionVector3} initialCenter
 * @returns {import("./collision.js").CharacterControllerV1}
 */
export function createCharacterControllerV1(config, initialCenter) {
  record(config, "character configuration");
  if (config.schemaVersion !== 1) throw new Error("Character configuration schemaVersion must be 1.");
  const radius = number(config.radiusM, 2, "radiusM", .01);
  const height = number(config.heightM, 5, "heightM", radius * 2);
  const tileSize = number(config.tileSizeM, 1000, "tileSizeM", 1);
  const dt = number(config.fixedStepSeconds, collisionLimits.maxStepSeconds, "fixedStepSeconds", 1/120);
  const gravity = number(config.gravityMps2, 100, "gravityMps2", .01);
  const maxSpeed = number(config.maxHorizontalSpeedMps, 100, "maxHorizontalSpeedMps", .01);
  const maxFallSpeed = number(config.maxFallSpeedMps, 1000, "maxFallSpeedMps", .01);
  const halfSpan = height / 2 - radius;
  const coordinateLimit = collisionLimits.maxCoordinate;
  vector(initialCenter, coordinateLimit, "initialCenter");
  for (const [axis, extent] of [[0,radius],[1,height/2],[2,radius]]) {
    number(initialCenter[axis]-extent, coordinateLimit, "initial capsule min");
    number(initialCenter[axis]+extent, coordinateLimit, "initial capsule max");
  }
  let position = [...initialCenter];
  /** @type {number[]} */
  let velocity = [0, 0, 0];
  let tick = 0;
  /** @type {number | null} */
  let collisionRevision = null;
  /** @type {import("./collision.js").CharacterMovementFrame["status"]} */
  let status = "ready";
  /** @type {import("./collision.js").CharacterMovementFrame["collisionQuality"]} */
  let collisionQuality = null;
  let grounded = false;
  const snapshot = () => ({
    schemaVersion: 1, tick, collisionRevision, status, collisionQuality,
    position: [...position], velocity: [...velocity], grounded,
  });
  const blocked = (reason, revision) => {
    collisionRevision = revision;
    status = reason;
    collisionQuality = null;
    grounded = false;
    return snapshot();
  };

  /** Validate and index the whole snapshot before changing authoritative state. */
  function collisionColumns(query) {
    if (!Array.isArray(query.tiles) || query.tiles.length > CHARACTER_TILE_LIMIT)
      throw new RangeError("Character collision snapshot exceeds 256 columns.");
    const columns = new Map();
    let colliderCount = 0;
    for (const tile of query.tiles) {
      record(tile, "collision column");
      if (tile.revision !== query.revision) throw new Error("Collision column revision must match the snapshot revision.");
      if (!Number.isSafeInteger(tile.tx) || !Number.isSafeInteger(tile.tz))
        throw new TypeError("Character collision column coordinates must be safe integers.");
      const x = number(tile.tx * tileSize, coordinateLimit, "column min x");
      const z = number(tile.tz * tileSize, coordinateLimit, "column min z");
      const maxX = number(x + tileSize, coordinateLimit, "column max x");
      const maxZ = number(z + tileSize, coordinateLimit, "column max z");
      const key = `${tile.tx}:${tile.tz}`;
      if (columns.has(key)) throw new Error("Duplicate character collision column.");
      if (tile.quality !== "detail" && tile.quality !== "coarse")
        throw new TypeError("Collision columns must contain authoritative detail or coarse collision.");
      if (!Array.isArray(tile.colliders) || colliderCount + tile.colliders.length > CHARACTER_COLLIDER_LIMIT)
        throw new RangeError("Character collision snapshot exceeds 4096 colliders.");
      colliderCount += tile.colliders.length;
      const colliders = tile.colliders.map(collider => {
        box(collider);
        if (collider.min[0] < x || collider.max[0] > maxX || collider.min[2] < z || collider.max[2] > maxZ)
          throw new RangeError("Collision AABB must be contained in its authoritative column footprint.");
        // Minkowski sum: the upright capsule's central line segment expands
        // the stationary box vertically; the existing exact sphere/box query
        // then supplies capsule contact time and normal without a new kernel.
        const expanded = {
          min: [collider.min[0], collider.min[1] - halfSpan, collider.min[2]],
          max: [collider.max[0], collider.max[1] + halfSpan, collider.max[2]],
        };
        box(expanded);
        return expanded;
      });
      columns.set(key, { quality: tile.quality, colliders });
    }
    return columns;
  }

  function sweepAxis(center, displacement, colliders) {
    const axis = displacement.findIndex(component => component !== 0);
    if (axis === -1) return { position: [...center], contacted: false, supporting: false };
    let time = 1;
    let contacted = false;
    let supporting = false;
    let normal = null;
    for (const collider of colliders) {
      // Along an axis the perpendicular separation never changes. If the
      // perpendicular distance is already the radius, this path can only
      // graze the expanded box. This also handles the small nonzero normal
      // component created by rounded-corner arithmetic at flat tile seams.
      // Real overlaps exceeding the shared collision tolerance still sweep.
      const perpendicular = center.map((value, i) => i === axis ? 0 :
        value - clamp(value, collider.min[i], collider.max[i]));
      if (Math.hypot(...perpendicular) >= radius - EPSILON) continue;
      const contact = sweepSphereAabb({ center, radius }, displacement, collider);
      if (!contact || dot(displacement, contact.normal) >= 0) continue;
      // Ignore separating contacts. Resolve true opposing contacts at earliest TOI.
      if (contact.time < time) {
        time = contact.time;
        supporting = false;
        normal = null;
      }
      if (contact.time === time) {
        contacted = true;
        supporting ||= contact.normal[1] >= .5;
        // Deterministic tie-breaking for simultaneous unsupported normals.
        if (!normal || contact.normal[0] < normal[0] ||
          (contact.normal[0] === normal[0] && (contact.normal[1] < normal[1] ||
            (contact.normal[1] === normal[1] && contact.normal[2] < normal[2])))) normal = contact.normal;
      }
    }
    return { position: at(center, displacement, time), contacted, supporting, normal };
  }

  function coveredPath(start,target,columns) {
    const minTileX = Math.floor(number(Math.min(start[0], target[0])-radius, coordinateLimit, "sweep min x")/tileSize);
    const maxTileX = Math.floor(number(Math.max(start[0], target[0])+radius, coordinateLimit, "sweep max x")/tileSize);
    const minTileZ = Math.floor(number(Math.min(start[2], target[2])-radius, coordinateLimit, "sweep min z")/tileSize);
    const maxTileZ = Math.floor(number(Math.max(start[2], target[2])+radius, coordinateLimit, "sweep max z")/tileSize);
    number(Math.min(start[1],target[1])-height/2, coordinateLimit, "sweep min y");
    number(Math.max(start[1],target[1])+height/2, coordinateLimit, "sweep max y");
    if ((maxTileX-minTileX+1)*(maxTileZ-minTileZ+1)>CHARACTER_TILE_LIMIT)
      throw new RangeError("Character swept footprint exceeds collision column budget.");
    const colliders = [];
    let coarse = false;
    for(let tx=minTileX;tx<=maxTileX;tx++) {
      for(let tz=minTileZ;tz<=maxTileZ;tz++) {
        const column = columns.get(`${tx}:${tz}`);
        if (!column) return null;
        coarse ||= column.quality === "coarse";
        for (const collider of column.colliders) colliders.push(collider);
      }
    }
    return {colliders,coarse};
  }

  return {
    getSnapshot: snapshot,
    step(input, query) {
      record(input, "character input");
      if (!Array.isArray(input.horizontalVelocityMps) || input.horizontalVelocityMps.length !== 2)
        throw new TypeError("Character horizontalVelocityMps must contain two components.");
      const [vx, vz] = input.horizontalVelocityMps;
      number(vx, maxSpeed, "character x velocity"); number(vz, maxSpeed, "character z velocity");
      if (Math.hypot(vx, vz) > maxSpeed + EPSILON)
        throw new RangeError("Character horizontal speed exceeds configuration.");
      record(query, "collision query");
      if (query.schemaVersion !== 1 || !Number.isSafeInteger(query.revision) || query.revision < 0)
        throw new RangeError("Character collision query requires schemaVersion 1 and a nonnegative safe integer revision.");
      if (collisionRevision !== null && query.revision < collisionRevision)
        return blocked("stale-collision", collisionRevision);

      const columns = collisionColumns(query);
      const vy = Math.max(-maxFallSpeed, velocity[1] - gravity * dt);
      const displacement = [vx * dt, vy * dt, vz * dt];
      const target = at(position, displacement, 1);
      // The rectangular swept footprint conservatively contains the x-then-z
      // motion path and the entire capsule radius even if a wall stops an axis.
      const coverage=coveredPath(position,target,columns);
      if(!coverage)return blocked("missing-collision",query.revision);
      const {colliders}=coverage;
      let coarse=coverage.coarse;
      // An edit may introduce geometry intersecting a previously safe actor.
      // Stop rather than choosing an unbounded depenetration direction or
      // falsely declaring support; the authoritative host must reconcile it.
      for (const collider of colliders) {
        const contact = intersectSphereAabb({ center: position, radius }, collider);
        if (contact && contact.penetration > EPSILON)
          return blocked("overlapping-collision", query.revision);
      }

      const horizontalX = sweepAxis(position,[displacement[0],0,0],colliders);
      const horizontalZ = sweepAxis(horizontalX.position,[0,0,displacement[2]],colliders);
      let vertical = sweepAxis(horizontalZ.position,[0,displacement[1],0],colliders);
      let edgeVx=0,edgeVz=0;
      if(vertical.contacted&&!vertical.supporting&&vertical.normal&&vertical.normal[1]>0) {
        // A rounded edge with a shallow upward normal is not a supporting
        // floor. Project the remaining gravity displacement tangentially,
        // then use the existing exact axis sweeps for lateral clearance and
        // the remaining fall. Never tunnel through another obstacle.
        const remaining=target[1]-vertical.position[1];
        const [nx,ny,nz]=vertical.normal;
        const dx=-remaining*ny*nx,dz=-remaining*ny*nz;
        const scale=Math.min(1,radius/Math.hypot(dx,dz));
        const slide=[dx*scale,remaining,dz*scale];
        const edgeStart=vertical.position;
        const edgeCoverage=coveredPath(edgeStart,at(edgeStart,slide,1),columns);
        if(!edgeCoverage)return blocked("missing-collision",query.revision);
        coarse ||= edgeCoverage.coarse;
        const lateralX=sweepAxis(edgeStart,[slide[0],0,0],edgeCoverage.colliders);
        const lateralZ=sweepAxis(lateralX.position,[0,0,slide[2]],edgeCoverage.colliders);
        edgeVx=(lateralZ.position[0]-edgeStart[0])/dt;
        edgeVz=(lateralZ.position[2]-edgeStart[2])/dt;
        vertical=sweepAxis(lateralZ.position,[0,remaining,0],edgeCoverage.colliders);
      }
      // All validation and queries completed; commit one deterministic step.
      position = vertical.position;
      grounded = vertical.contacted && vertical.supporting;
      // Non-supporting edge/wedge contacts preserve falling velocity. The
      // swept position still stops at collision, never inventing support.
      velocity = [(horizontalX.contacted ? 0 : vx)+edgeVx, grounded ? 0 : vy,
        (horizontalZ.contacted ? 0 : vz)+edgeVz];
      collisionRevision = query.revision;
      collisionQuality = coarse ? "coarse" : "detail";
      status = "advanced";
      tick++;
      return snapshot();
    },
  };
}

/** Bounds for a portable occupied-cell query. No renderer, world clock,
 * authority, mutable source asset, or visual LOD selection is involved. */
export const occupiedVoxelCapsuleLimits = Object.freeze({
  maxProfiles: 4, maxDimension: 256, maxCellsPerProfile: 1_048_576,
  maxTotalCells: 2_097_152, maxDisplacementM: 16,
});

/** Construct an immutable union of authoritative occupied local cells. Exact
 * capsule contact uses the existing sphere/AABB kernels after vertically
 * extruding each occupied cell by the capsule's central segment. */
export function createOccupiedVoxelCapsuleColliderV1(config) {
  record(config, "occupied voxel collider");
  if (config.schemaVersion !== 1) throw new RangeError("Unsupported occupied voxel collider version.");
  const centre = [...vector(config.centre, collisionLimits.maxCoordinate, "occupied voxel centre")];
  const limits = occupiedVoxelCapsuleLimits;
  if (!Array.isArray(config.profiles) || !config.profiles.length || config.profiles.length > limits.maxProfiles) {
    throw new RangeError("Occupied voxel profile count is out of bounds.");
  }
  let totalCells = 0;
  const profiles = config.profiles.map((p) => {
    record(p, "occupied voxel profile");
    const origin = [...vector(p.origin, collisionLimits.maxCoordinate, "occupied voxel origin")];
    const cellSize = number(p.cellSize, collisionLimits.maxCoordinate, "occupied voxel cell size", .000001);
    const dimensions = [...vector(p.dimensions, limits.maxDimension, "occupied voxel dimensions")];
    if (dimensions.some(n => !Number.isSafeInteger(n) || n < 1)) throw new RangeError("Invalid occupied voxel dimensions.");
    const volume = dimensions.reduce((v,n) => v*n,1);
    totalCells += volume;
    if (volume > limits.maxCellsPerProfile || totalCells > limits.maxTotalCells) throw new RangeError("Occupied voxel volume exceeds query limits.");
    vector(origin.map((o,i)=>o+dimensions[i]*cellSize), collisionLimits.maxCoordinate, "occupied voxel extent");
    if (!Array.isArray(p.occupied) || !p.occupied.length || p.occupied.length > volume || p.occupied.some(i => !Number.isSafeInteger(i) || i < 0 || i >= volume)) {
      throw new RangeError("Invalid occupied voxel indices.");
    }
    const occupied = new Set(p.occupied);
    if (occupied.size !== p.occupied.length) throw new RangeError("Duplicate occupied voxel index.");
    return {origin,cellSize,dimensions,occupied};
  });
  return Object.freeze({
    sweep(request) {
      record(request,"occupied voxel capsule sweep");
      const from = vector(request.fromFoot, collisionLimits.maxCoordinate,"capsule start foot");
      const to = vector(request.toFoot, collisionLimits.maxCoordinate,"capsule end foot");
      if (Math.hypot(...to.map((v,i)=>v-from[i])) > limits.maxDisplacementM) throw new RangeError("Occupied voxel capsule displacement exceeds query limits.");
      const radius = number(request.radiusM, 32,"capsule radius",.000001);
      const height = number(request.heightM, 64,"capsule height",radius*2);
      if (typeof request.allowOverlappingOutwardRetreat !== "boolean") throw new TypeError("Explicit legacy retreat policy required.");
      const p = request.placement;
      record(p,"occupied voxel placement");
      const translation = vector(p.translation, collisionLimits.maxCoordinate,"occupied voxel translation");
      const scale = number(p.scale, 1000,"occupied voxel scale",.001);
      const yaw = number(p.yawRadians, collisionLimits.maxCoordinate,"occupied voxel yaw");
      if (typeof p.mirrorZ !== "boolean") throw new TypeError("Explicit mirror policy required.");
      const c = Math.cos(yaw), s = Math.sin(yaw), mirror = p.mirrorZ ? -1 : 1;
      const local = ([x,y,z]) => {
        const a = x-translation[0], b = z-translation[2];
        return [(c*a-s*b)/scale,(y+height/2-translation[1])/scale,mirror*(s*a+c*b)/scale];
      };
      const a = local(from), b = local(to), delta = b.map((v,i)=>v-a[i]);
      const rad = radius/scale, half = (height/2-radius)/scale;
      let hit = false, overlapsStart = false;
      for (const {origin:[ox,oy,oz],dimensions:[gx,gy,gz],cellSize:h,occupied} of profiles) {
        const lo = (a,b,o,pad)=>Math.floor((Math.min(a,b)-pad-o-EPSILON)/h);
        const hi = (a,b,o,pad)=>Math.floor((Math.max(a,b)+pad-o+EPSILON)/h);
        for(let z=Math.max(0,lo(a[2],b[2],oz,rad));z<=Math.min(gz-1,hi(a[2],b[2],oz,rad));z++)
          for(let y=Math.max(0,lo(a[1],b[1],oy,rad+half));y<=Math.min(gy-1,hi(a[1],b[1],oy,rad+half));y++)
            for(let x=Math.max(0,lo(a[0],b[0],ox,rad));x<=Math.min(gx-1,hi(a[0],b[0],ox,rad));x++) {
              if(!occupied.has(x+gx*(y+gy*z)))continue;
              const box={min:[ox+x*h,oy+y*h-half,oz+z*h],max:[ox+(x+1)*h,oy+(y+1)*h+half,oz+(z+1)*h]};
              // Inputs, transform, scale and extents are bounded above. The
              // local centre may exceed world-coordinate bounds after scaling,
              // so use the same validated internals, not public world wrappers.
              const start=sphereBoxContact({center:a,radius:rad},box),end=sphereBoxContact({center:b,radius:rad},box);
              overlapsStart ||= (start?.penetration??0)>EPSILON;
              const swept=sweepRoundedBox({center:a,radius:rad},delta,box);
              // Touching contact that moves away is not positive penetration.
              const separatingTouch = start && start.penetration<=EPSILON && (end?.penetration??0)<=EPSILON && dot(delta,delta)>0 && dot(delta,start.normal)>=0;
              if(swept&&!(swept.startsInContact&&separatingTouch))hit=true;
            }
      }
      // The squared radial distance along a straight segment is convex.
      // A nonnegative initial radial derivative certifies nondecreasing
      // separation over the entire segment, not merely its endpoint.
      const radialDeparture=(a[0]-centre[0])*delta[0]+(a[2]-centre[2])*delta[2];
      const outward = overlapsStart && radialDeparture>=0 && Math.hypot(b[0]-centre[0],b[2]-centre[2]) > Math.hypot(a[0]-centre[0],a[2]-centre[2])+EPSILON;
      const legacyRetreat = hit && request.allowOverlappingOutwardRetreat && outward;
      return Object.freeze({blocked:hit&&!legacyRetreat,overlapsStart,legacyRetreat});
    },
  });
}
