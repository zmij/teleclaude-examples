// The jokes /cat answers with: on purpose now and then, and in place of every real error.
// Real errors are still returned and logged in full for the owner; only the person sees a joke.

export const FAILURES = [
  "This is an NSFW cat.",
  "We found a cat, but we don't show it to you because of possible cat rights infringement.",
  "The cat saw the camera and left. Classic.",
  "This cat is in a meeting. Please try again after its nap.",
  "Our lawyers are reviewing this cat. The cat is reviewing our lawyers.",
  "The cat refused to sign the model release form.",
  "Cat located. Cat is a loaf. Loaves cannot be photographed.",
  "This cat is only available to premium humans.",
  "The cat knocked the sticker off the table.",
  "Error 418: I'm a teapot. The cat is inside the teapot.",
  "This cat has unionised. Negotiations are ongoing.",
  "We found a cat, but it is currently being a dog. Please hold.",
  "The cat is not lost. It just doesn't want to be found.",
  "Too many cats were requested. The cats are now requesting you.",
];

/** Picks a joke with `rng` (a function returning [0, 1)). */
export function pickFailure(rng = Math.random, list = FAILURES) {
  return list[Math.floor(rng() * list.length) % list.length];
}
