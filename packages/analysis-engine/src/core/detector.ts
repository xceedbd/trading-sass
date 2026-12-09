/**
 * Every engine building block implements this. Detectors are pure: the same
 * input always gives the same output (no clock, random, I/O or shared state).
 */
export interface IDetector<I, O> {
  readonly name: string;
  detect(input: I): O;
}
