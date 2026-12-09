/** A dependency the API needs (database, Redis...). `check` throws when it is down. */
export interface IHealthCheck {
  readonly name: string;
  check(): Promise<void>;
}
