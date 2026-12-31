# Texture credits

Microscopy textures in `packages/client/public/textures/`. All were resized to a longest side of 1024px or less and re-encoded as JPEG. The clot image was also cropped to remove its text overlay. Nothing else was altered.

Licence verification:
- Wikimedia Commons files: `LicenseShortName` read from the Commons API `extmetadata` (`action=query&prop=imageinfo&iiprop=extmetadata`) on 2026-12-31.
- NIH Flickr files: the Flickr oEmbed endpoint (`flickr.com/services/oembed`) returned `"license": "Public Domain Mark"`, and Openverse listed them as `pdm 1.0`. The uploader is the National Institutes of Health (NIH) account.

| Local path | Title | Author | Licence (exact) | Source URL | Verification |
|---|---|---|---|---|---|
| `packages/client/public/textures/tunnel-wall-cilia-purple.jpg` | Influenza A virions on cilia human nasal epithelium SEM high magnification (cilia close-up; virions are tiny green dots) | Phage1990 | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:Influenza_A_virions_on_cilia_human_nasal_epithelium_SEM_high_magnification.jpg | Commons extmetadata `LicenseShortName: CC BY 4.0`. Attribution required (author, licence, link). |
| `packages/client/public/textures/tunnel-wall-cilia-field.jpg` | SEM micrograph of influenza A virions infecting primary human airway organoid cultures showing differentiated cilia | Phage1990 | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:SEM_micrograph_of_influenza_A_virions_infecting_primary_human_airway_organoid_cultures_showing_differentiated_cilia.jpg | Commons extmetadata `LicenseShortName: CC BY 4.0`. Attribution required. |
| `packages/client/public/textures/tunnel-wall-epithelium-mesh.jpg` | iPS cell-derived RPE tissue (SEM, cell surface next to a fibre mesh) | National Institutes of Health (NIH) | Public Domain Mark 1.0 (`Public Domain Mark` on Flickr) | https://www.flickr.com/photos/nihgov/49085474923/ | Flickr oEmbed `license: Public Domain Mark`; Openverse `pdm 1.0`. |
| `packages/client/public/textures/neutrophil-sem-mrsa.jpg` | Methicillin-resistant Staph bacteria (SEM; a neutrophil in red with MRSA in yellow, NIAID) | NIAID / National Institutes of Health (NIH) | Public Domain Mark 1.0 | https://www.flickr.com/photos/nihgov/49234831117/ | Flickr oEmbed `license: Public Domain Mark`; Openverse `pdm 1.0`. |
| `packages/client/public/textures/bg-fluorescent-cells.jpg` | Bovine Pulmonary Artery Endothelial Cells Fluorescent Image (nuclei blue, actin green, mitochondria red) | Erin Rod | CC BY 4.0 | https://commons.wikimedia.org/wiki/File:Bovine_Pulmonary_Artery_Endothelial_Cells_Fluorescent_Image.jpg | Commons extmetadata `LicenseShortName: CC BY 4.0`. Attribution required. |
| `packages/client/public/textures/blood-cells-sem-grey.jpg` | Red blood cells infected with malaria (SEM, close-up of red cell membranes) | Rick Fairhurst and Jordan Zuspann, NIAID, NIH | Public domain | https://commons.wikimedia.org/wiki/File:Red_blood_cells_infected_with_malaria.jpg (original: https://www.flickr.com/photos/nihgov/25534997493/) | Commons extmetadata `LicenseShortName: Public domain`; credit line is the NIH Flickr original. |
| `packages/client/public/textures/fibrin-mesh-sem.jpg` | Blood clot in scanning electron microscopy (cropped to remove the instrument text overlay) | Janice Carr, CDC | Public domain | https://commons.wikimedia.org/wiki/File:Blood_clot_in_scanning_electron_microscopy.jpg | Commons extmetadata `LicenseShortName: Public domain`; credit is CDC PHIL (US Government work). |
| `packages/client/public/textures/hazard-bacteria-orange.jpg` | Group A Strep (SEM, colourised) | National Institutes of Health (NIH) / NIAID | Public Domain Mark 1.0 | https://www.flickr.com/photos/nihgov/52606905281/ | Flickr oEmbed `license: Public Domain Mark`; Openverse `pdm 1.0`. |
| `packages/client/public/textures/hazard-bacteria-red-rod.jpg` | Klebsiella Bacteria (SEM, colourised, on a human neutrophil surface) | NIAID / National Institutes of Health (NIH) (EXIF: David Dorward, Ph.D., NIAID Rocky Mountain Labs) | Public Domain Mark 1.0 | https://www.flickr.com/photos/nihgov/39019299760/ | Flickr oEmbed `license: Public Domain Mark`; Openverse `pdm 1.0`. |

## Attribution text for CC BY 4.0 items (shown in-game or on the credits screen)

- "Influenza A virions on cilia human nasal epithelium SEM" and "SEM micrograph of influenza A virions infecting primary human airway organoid cultures" by Phage1990, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/), via Wikimedia Commons. Resized and recompressed.
- "Bovine Pulmonary Artery Endothelial Cells Fluorescent Image" by Erin Rod, licensed CC BY 4.0, via Wikimedia Commons. Resized and recompressed.

## Skipped

- CC BY-SA, NC and ND images (for example the Blausen neutrophil, "Red blood cells (2)", "Confocal micrograph of stained HeLa"). They are not allowed by the licence rule.
- NIH BioArt neutrophil images: public domain, but they are illustrations rather than micrographs.
- "Scanning electron micrographs of ileal mucosa ... mucus and villus damage" (CC BY 4.0): a labelled multi-panel figure with arrows and scale bars, which is unusable as a texture.
- Openverse hit its rate limit (throttled for about a day) and Commons search often returned "too busy", so the search was narrower than planned. No true neutrophil-only SEM or mucus-strand close-up was found. `fibrin-mesh-sem.jpg` stands in for the fibre network.
