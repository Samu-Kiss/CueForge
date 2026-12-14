# linkseg-web (vendored subset)

Copied unchanged from https://github.com/elicwhite/LinkSeg-web (MIT, see `LICENSE`),
because the package is not published on npm. Only the pure pieces are kept:
beat-window building, mel front-end, decoder and types. Model loading and inference
live in `src/core/ml/` so they can share the model cache with Beat This.

The LinkSeg model weights are **CC-BY 4.0**: M. Buisson, B. McFee, S. Essid,
"Using Pairwise Link Prediction and Graph Attention Networks for Music Structure
Analysis", ISMIR 2024 (https://github.com/morgan76/LinkSeg). Attribution is shown in the UI.
