# Banana Studio — Photorealistic 3D Cavendish Banana (*Musa acuminata*)

Live site: **https://landrcy.github.io/banana-studio/**

A real-life 3D photogrammetry-scanned Cavendish banana (*Musa acuminata*) built with **Three.js + TypeScript + Vite**, featuring physically based `MeshPhysicalMaterial` rendering, real studio HDRI lighting, articulated peeling, and full botanical disassembly.

## Highlights
- **Real-Life 3D Photogrammetry Mesh & 2K PBR Textures:** Built from the CC0 Poly Haven *Bananas* 3D scan (`bananas_d` 5,860-tri single specimen + `bananas_bunch` 25,876-tri hand) with real 2K diffuse albedo, OpenGL normal map, and packed AO/roughness/metalness maps.
- **UV-Preserving Botanical Dissection:** Exact Sutherland-Hodgman triangle clipping dissects the real scanned outer peel into 5 double-walled petals, woody pedicel stalk, and floral calyx tip while preserving 100% of the original photogrammetry UVs.
- **Photographic Inner Macro PBR Maps:** 1024×1024 albedo, tangent-space normal, and roughness maps for the spongy fibrous endocarp pith, creamy peeled fruit flesh, and freshly sliced 3-carpel cross-section caps.
- **Real Studio HDRI & Dynamic Soft Shadows:** Lit by Poly Haven's CC0 `photo_studio_01` HDRI via `PMREMGenerator` with `PCFSoftShadowMap` shadows and **Dark Studio**, **Daylight Studio**, and **Blueprint CAD** modes.

## Asset Credits (CC0 Public Domain)
- 3D Photogrammetry *Bananas* scan & 2K PBR maps: [Poly Haven](https://polyhaven.com/a/bananas) (CC0)
- *Photo Studio 01* HDRI: [Poly Haven](https://polyhaven.com/a/photo_studio_01) (CC0)
