# Hero model provenance — adventurer.glb (wardrobe v5)

## Fitted mystic footwear

The release GLB is 24,096,036 bytes. Its SHA-256 is
`35a3053e43fdb5d62b5384c8cf194476f2215bb22bdab8e427b180a0ee268ae0`.

Codex separated the approved Wizard sculpt at the garment boundary. In the
intake, the mystic boot slot also displayed the flared bottom of the robe
when plate legs were equipped. The two fitted shoes remain on
`HeroGearBootsRobe` (1,931 triangles). The 2,526 hem triangles now follow
`HeroGearLegsRobe` (4,476 triangles including its original 1,950).

The split classifies connected surfaces across UV seams. Vertex positions,
normals, UVs, joint indices, weights and triangle winding are preserved.
The two existing materials use the same Wizard base color, normal and
metallic-roughness textures. The hem now takes the robe leg tint. The shoes
retain the boot tint. The total remains 193,952 triangles.

## Approved input

The unmodified v5 intake file was 24,096,032 bytes. Its SHA-256 is
`3da49355deef1568c6191c6a7cd467282bff9dcb934ab6262627893ae724e121`.
It was supplied as `state/art-intake/hero-v5-approved/hero-wardrobe-v5.glb`
with the Austin-approved sculpted leather hero and the eight-outfit sheets
`hero-wardrobe-v5-sheet.png` and `hero-wardrobe-v5-pose-sheet.png`.

## License and source origin
The integration notes identify the accepted base as Grab3D’s CC0 Leather Armor
Warrior, an AI-assisted sculpt cleaned in Blender. The archive contains no
separate license file for that base.

`hero-wardrobe-v5-source.zip` contains fitted geometry, reproducibility scripts,
copies of source licenses and SHA-256 references in `WARDROBE-INTEGRATION.md`.
It omits the upstream GLB binaries and has no separate SHA256SUMS file.

Source URLs (all CC0):
- Leather Armor Warrior (accepted base): https://grab3d.com/models/characters/leather-armor-warrior/
- Medieval Villager: https://grab3d.com/models/characters/medieval-villager/
- Armored Knight: https://grab3d.com/models/characters/armored-knight/
- Wizard: https://grab3d.com/models/characters/wizard/
- Hooded Cloak (outfit cape/coif): https://mint.gg/free-3d-models/hooded-cloak
- Hooded Wizard Robe (robe/hood/lining): https://mint.gg/free-3d-models/hooded-wizard-robe
- Medieval Knight Helmet: https://mint.gg/free-3d-models/medieval-knight-helmet
- MPFB2 2.0.18 / MakeHuman CC0 system assets (anatomical neck only): https://github.com/makehumancommunity/mpfb2

Source GLB SHA256 (from `WARDROBE-INTEGRATION.md`):
- warrior-rigged.glb `f35915e9252a21f8d9109afd778d4cbdb7bed2ad8424a426d36cef7832afe79a`
- armored-knight/source.glb `5a6073df01941b2e5a98d98b34e2924e5dae75c352eeb45d3fc148692a169b4c`
- hooded-cloak/source.glb `97393a634661bf9fe1e1f6c1abe6db11b146d691a4233f1f0eb905b63aa1538b`
- hooded-wizard-robe/source.glb `09a3d0fa3eeea38e8f1fbc8698a15f886019a78c3c1a28d9a069b69951c5f2a8`
- knight-helmet/source.glb `51063b6b434a6bd98ff910f8d4c68ba68ab0b1a0007827015757412e8f958652`
- medieval-villager/source.glb `c7e547bdf9da3e770f8b89b25ef78ff241601678f08ba487ce374f02aac57c2d`
- realistic-knight-helmet/source-lod.glb `227e9a67276bfe67c9404389a041a2820aad540ca7f47d5fcacb066234fcbe52`

The original source archives remain in the handoff. The runtime uses the
corrected GLB identified above.

## Compatibility notes (verified by structural test)
- 18 joints preserved in original order; skin inverse-bind bytes unchanged;
  8 clips × 54 channels with byte-identical sampler input/output data;
  node transforms unchanged; only hierarchy change is 5 new neutral meshes
  (`HeroNeutralArmor`, `HeroNeutralTunicSkirt`, `HeroNeutralLegs`,
  `HeroNeutralGloves`, `HeroNeutralBoots`) appended as children of `HeroRig`,
  skinned against original skin 0 (18 joints). Each appears only when its
  matching equipped piece is absent.
- Legacy weapons, shields, pendant, ring and quiver mesh payloads are
  byte-identical; body/armor/hair geometry is the approved re-sculpt.
- All 23 images embedded in the GLB (19 JPEG, 4 PNG); no external URIs and no
  decoder extensions (KHR_texture_basisu / draco / meshopt absent).

## Release status
Codex owns the integration and cache update. The hero targets cache v36
after the v35 UI update in #235. Release requires the independent native
visual and performance checks.
