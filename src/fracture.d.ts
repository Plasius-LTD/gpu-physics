export type FractureVector3 = readonly [number,number,number];
export interface PvoxFracturePlacementV1 {
  readonly baseContentHash: string;
  readonly basePageSetHash: string;
  readonly placementId: string;
  readonly gridVersion: string;
  readonly revision: number;
  readonly rootHash: string;
  readonly latestJournalHash: string;
}
/** Safe correlation fields from reviewed, host-verified physical records. */
export interface PvoxFractureEvidenceV1 {
  readonly subjectContentHash: string;
  readonly physicalInventoryHash: string;
  readonly massPropertiesEvidenceHash: string;
  readonly bondGraphEvidenceHash: string;
  readonly interiorLayersEvidenceHash: string;
}
export interface PvoxFractureMaterialRegionV1 {
  readonly regionIndex: number;
  readonly regionId: string;
  readonly materialId: string;
}
export interface PvoxFractureCellV1 {
  /** Row-major x + sizeX * (y + sizeY*z) in the host's solid collision grid. */
  readonly index: number;
  readonly regionIndex: number;
  /** Positive safe integer microkilograms (1 mg). Host reconciles quantization with reviewed mass. */
  readonly massMicroKg: number;
}
export interface PvoxFractureBondV1 {
  /** Canonical a < b, face-neighbour endpoints. */
  readonly a: number;
  readonly b: number;
}
/** Caller is the authenticated, verified PVOX collision/journal authority. */
export interface PvoxFractureSourceV1 {
  readonly schemaVersion: 1;
  readonly geometryMode: "solid";
  readonly occupancyKind: "verified-solid-collision";
  readonly placement: PvoxFracturePlacementV1;
  readonly evidence: PvoxFractureEvidenceV1;
  readonly gridDimensions: FractureVector3;
  /** Cubic cell size after host projection, using grid-local metric coordinates. */
  readonly cellSizeMetres: number;
  readonly regions: readonly PvoxFractureMaterialRegionV1[];
  readonly cells: readonly PvoxFractureCellV1[];
  readonly bonds: readonly PvoxFractureBondV1[];
}
/** Identity/linkage projection of an already verified canonical placement journal; no attestation tokens. */
export interface PvoxFractureJournalLinkV1 {
  readonly baseContentHash: string;
  readonly basePageSetHash: string;
  readonly placementId: string;
  readonly gridVersion: string;
  readonly operationId: string;
  readonly expectedRevision: number;
  readonly resultingRevision: number;
  readonly previousJournalHash: string;
  readonly expectedRootHash: string;
  readonly resultingRootHash: string;
  readonly journalHash: string;
}
export interface PvoxFractureCommitV1 {
  readonly schemaVersion: 1;
  readonly journal: PvoxFractureJournalLinkV1;
  /** Accepted bond break decisions (not a strength or damage request), sorted lexicographically. */
  readonly severedBonds: readonly PvoxFractureBondV1[];
}
export interface PvoxFractureRegionLedgerV1 {
  readonly regionIndex: number;
  readonly occupiedCells: number;
  readonly massMicroKg: number;
}
export interface PvoxFractureBoundsV1 {
  /** Inclusive min, exclusive max; grid-local cell coordinates. */
  readonly min: FractureVector3;
  readonly max: FractureVector3;
}
export interface PvoxFractureFragmentV1 {
  /** Minimum original occupied cell index; stable identity within the source placement. */
  readonly anchorCellIndex: number;
  readonly cellIndices: readonly number[];
  readonly massMicroKg: number;
  readonly regions: readonly PvoxFractureRegionLedgerV1[];
  readonly boundsCells: PvoxFractureBoundsV1;
  /** Metric coordinates relative to grid origin; host applies placement transform. */
  readonly centerOfMassMetres: FractureVector3;
  /** Symmetric inertia tensor about COM, kg m², [xx, yy, zz, xy, xz, yz]. */
  readonly inertiaKgM2: readonly [number,number,number,number,number,number];
  readonly activeBonds: readonly PvoxFractureBondV1[];
  readonly activeBondCount: number;
}
export interface PvoxFractureSnapshotV1 {
  readonly schemaVersion: 1;
  readonly placement: PvoxFracturePlacementV1;
  readonly evidence: PvoxFractureEvidenceV1;
  readonly gridDimensions: FractureVector3;
  readonly cellSizeMetres: number;
  readonly materialRegions: readonly PvoxFractureMaterialRegionV1[];
  readonly totalMassMicroKg: number;
  readonly occupiedCells: number;
  readonly regions: readonly PvoxFractureRegionLedgerV1[];
  readonly activeBondCount: number;
  readonly fragments: readonly PvoxFractureFragmentV1[];
}
export interface PvoxFractureResultV1 {
  readonly status: "applied" | "replayed";
  readonly operationId: string;
  readonly snapshot: PvoxFractureSnapshotV1;
  readonly severedBondCount: number;
  /** Changed bond endpoints, not the full moved-world collision dirty region. */
  readonly dirtyBondBounds: PvoxFractureBoundsV1 | null;
}
export type PvoxFractureSettlementErrorCode = "invalid-input" | "limit-exceeded" | "aborted" |
  "identity-mismatch" | "stale-journal" | "conflicting-operation" | "bond-conflict" | "conservation-failure";
export class PvoxFractureSettlementError extends Error {
  readonly code: PvoxFractureSettlementErrorCode;
  constructor(code: PvoxFractureSettlementErrorCode);
}
export interface PvoxFractureSettlementV1 {
  getSnapshot(): PvoxFractureSnapshotV1;
  apply(request: PvoxFractureCommitV1, options?: { readonly signal?: AbortSignal }): PvoxFractureResultV1;
}
/** Settlement only: no force decision, asset decoding, attestation verification or durable journal write. */
export function createPvoxFractureSettlementV1(source: PvoxFractureSourceV1): PvoxFractureSettlementV1;
