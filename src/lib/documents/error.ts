/** Something to put right before a file can be made, worded for the person who asked for it. */
export class DocumentError extends Error {
  readonly kind = "shown";
}
