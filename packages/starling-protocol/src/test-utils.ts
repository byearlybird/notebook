import {
  parseBlobID,
  parseCiphertext,
  parseDeviceID,
  parseEpoch,
  parseJobID,
  parseKeyID,
  parseMutationID,
  parseSeq,
  parseSpaceID,
} from "./ids";
import { describeParseError } from "@studio/utils";
import type { ParseError, Result } from "@studio/utils";

/** A parse's value, for tests whose input is valid: input the relay would refuse fails the test, saying why. */
export function valid<T>(result: Result<T, ParseError>): T {
  if (!result.ok) throw new Error(describeParseError(result.error));
  return result.value;
}

// Values for tests, parsed as the relay or client parses them, so tests name
// IDs and positions with plain literals and never cast.
export const spaceID = (value: string) => valid(parseSpaceID(value));
export const deviceID = (value: string) => valid(parseDeviceID(value));
export const keyID = (value: string) => valid(parseKeyID(value));
export const blobID = (value: string) => valid(parseBlobID(value));
export const jobID = (value: string) => valid(parseJobID(value));
export const seq = (value: number) => valid(parseSeq(value));
export const mutationID = (value: number) => valid(parseMutationID(value));
export const epoch = (value: number) => valid(parseEpoch(value));
export const ciphertext = (value: string) => valid(parseCiphertext(value));
