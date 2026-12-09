# Placing the Bottleneck: Spatial Latent Scene Representations for World Models

Maciej Lewandowski<sup>1</sup>, Michael Pearce<sup>2</sup>, Tsun-Yi Yang<sup>2</sup>, Thomas J. Cashman<sup>2</sup>

<sup>1</sup>University of Manchester · <sup>2</sup>Graphcore

NeurIPS 2026 Workshop on World Models in Physical AI

**[Project page](https://mlewandowski0.github.io/placing_the_bottleneck_website/)** · **[Paper (arXiv:2612.11483)](https://arxiv.org/abs/2612.11483)**

![Three scene-memory interfaces: highway, bottleneck, and the proposed spatially placed bottleneck](assets/overview_figure.png)

## About

Bottleneck models for novel view synthesis compress the context views into a fixed set of *K* scene tokens.
This makes the scene representation compact and reusable, which is attractive for world models, but the tokens
carry no geometric information: the writer and the renderer must agree, by learning alone, on where things are
stored.

We give every token a fixed 3D cell and add a parameter-free, ray-based interaction with this memory. The same
relation between patch-centre rays and cells guides both writing context views into the memory and reading it
for a target view. This improves reconstruction substantially and makes the tokens spatially interpretable:
hiding the tokens of a region changes mainly that region of the rendered scene.

The project page includes an interactive view of the ray-to-cell routing and a demo that runs the model from
the paper in the browser.

## Abstract

Reliable and useful models of the physical world must preserve geometric structure as they generate predictions
across viewpoints. We explore scene representations that can integrate observations to satisfy repeated queries
under novel viewpoints, to give geometrically-consistent predictions. Highway Novel View Synthesis architectures
preserve observation-derived features and their camera provenance, achieving strong reconstruction quality but
with representation and decoder-visible context that grow with the number of observations. Fixed bottlenecks
instead compress observations into a bounded, target-independent scene memory, making them attractive as compact
and reusable world representations, but often at the cost of reduced reconstruction quality. We investigate
whether this performance gap between highway and bottleneck approaches is caused only by information
compression, or also by the loss of an explicit geometric relation between the scene representation and the
renderer. In a scaled-down SVSM architecture, adding scene tokens to a fixed bottleneck provides modest
performance gains: the gap remains 1.5 dB even with as many tokens as the highway. We then propose a
spatially-placed bottleneck variant of SceneTok, in which each latent slot is assigned a 3D region. A shared
parameter-free relation between patch-centre rays and latent cells guides both context-to-memory writes and
memory-to-target reads. On the CLEVR-TR dataset, spatial placement makes additional memory capacity
substantially more useful: in a model with 500 scene tokens, spatial placement improves mean-scene PSNR by
3.65 dB. The resulting memory supports localized scene edits: masking geometry-selected groups of cells produces
spatially-concentrated changes in the rendered scene, giving the latent memory a spatially-interpretable
structure. We validate this approach on MultiShapeNet, and find that the spatial variant improves six matched
model-scale and memory-capacity configurations by 0.70–1.08 dB. Together, these results suggest that the
effectiveness of compact scene memories depends not only on capacity (i.e. how much information they can store),
but also on whether the scene representation and renderer share a stable geometric relation.

## Citation

```bibtex
@inproceedings{lewandowski2026placing,
  title     = {Placing the Bottleneck: Spatial Latent Scene Representations for World Models},
  author    = {Lewandowski, Maciej and Pearce, Michael and Yang, Tsun-Yi and Cashman, Thomas J.},
  booktitle = {NeurIPS 2026 Workshop on World Models in Physical AI},
  year      = {2026}
}
```

## Running the page locally

```bash
python3 -m http.server 8000     # then open http://localhost:8000
```
