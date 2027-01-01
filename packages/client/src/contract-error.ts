/** One union attempt that produced a nested {@link ContractIssue}. */
export interface UnionBranch {
  /** JSON Pointer of the union value that was tried. */
  readonly instancePath: string;
  /** Zero-based attempt index, in schema order. */
  readonly index: number;
  /** Number of attempts the union has. */
  readonly count: number;
}

/** One structured response-contract mismatch. */
export interface ContractIssue {
  /** JSON Pointer into the received response value. */
  readonly instancePath: string;
  /** JSON Pointer identifying the generated schema location. */
  readonly schemaPath: string;
  /** Validator keyword or synthetic contract failure category. */
  readonly keyword: string;
  /** Human-readable diagnostic supplied by the validator. */
  readonly message?: string;
  /**
   * Union attempts this issue came from, outermost first; absent outside a
   * union attempt. When no union alternative matches, the `invalid_union`
   * issue is followed by the issues of each attempt that failed below the
   * union's own path.
   */
  readonly unionBranches?: readonly UnionBranch[];
}

/** Complete context retained by {@link SefariaContractError}. */
export interface SefariaContractErrorOptions {
  /** Generated OpenAPI operation identifier. */
  readonly operationId: string;
  /** HTTP method from the generated operation contract. */
  readonly method: string;
  /** Generated operation path template. */
  readonly path: string;
  /** Received HTTP status code. */
  readonly status: number;
  /** Structured validation failures. */
  readonly issues: readonly ContractIssue[];
  /** Original response, preserved for headers and transport metadata. */
  readonly response: Response;
}

/** Error thrown when a Sefaria response violates its generated contract. */
export class SefariaContractError extends Error {
  /** Generated OpenAPI operation identifier. */
  readonly operationId: string;
  /** HTTP method from the generated operation contract. */
  readonly method: string;
  /** Generated operation path template. */
  readonly path: string;
  /** Received HTTP status code. */
  readonly status: number;
  /** Structured validation failures. */
  readonly issues: readonly ContractIssue[];
  /** Original response, preserved for headers and transport metadata. */
  readonly response: Response;

  constructor(options: SefariaContractErrorOptions) {
    const summary = options.issues
      .map(
        (issue) =>
          `${issue.instancePath || "/"} ${issue.keyword}${
            issue.message ? `: ${issue.message}` : ""
          }`,
      )
      .join("; ");
    super(
      `Sefaria response contract mismatch for ${options.operationId} (${options.method} ${options.path}, HTTP ${options.status}): ${summary}`,
    );
    this.name = "SefariaContractError";
    this.operationId = options.operationId;
    this.method = options.method;
    this.path = options.path;
    this.status = options.status;
    this.issues = options.issues;
    this.response = options.response;
  }
}
