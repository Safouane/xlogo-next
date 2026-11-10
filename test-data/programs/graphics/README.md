<!-- SPDX-License-Identifier: Apache-2.0 -->
# Graphics test programs

Project-written programs for the image tests of specification section 12.5. Each `.logo` file is run in English on a 1000 by 1000 drawing at a device pixel ratio of 1. Its first line, a comment, says what it shows.

The reference images in `../../reference-images/graphics/` were made by XLogo-Next's own engine and checked by eye. **They are not captured from old XLogo.** Decision D1 of the 2D graphics plan asks the specifier to run these programs in old XLogo at 100% scaling and commit the PNGs, which then replace the engine-made ones.

Labels use a box renderer in the tests (every character is a solid box), so `020-label` checks placement and colour, not glyph shapes.

To remake the engine images after an intended change, run `UPDATE_REFERENCE_IMAGES=1 pnpm test`, then look at every changed image before committing.
