Map label font (map renderer v2, 2D map labels only)

File      NotoSansKR-map.woff2 (69,024 bytes), variable weight 100-900
Source    Noto Sans KR variable font, NotoSansKR-VF.ttf version 2.004
          (Adobe / Google; the copy installed with Windows 11,
          md5 89185390f356838a324a440b3b7119a8)
License   SIL Open Font License 1.1 (OFL.txt). Reserved Font Name: "Source".
          This subset is a Modified Version under the OFL (glyphs removed);
          its name stays "Noto Sans KR" (not a Reserved Font Name).
Subset    the characters in chars.txt (printable ASCII, a few arrows and the
          characters of every map label / pill / area / road name in
          assets/map/m-world.pack.json), all OpenType layout features:
            node tools/map-label-font.mjs
            pyftsubset NotoSansKR-VF.ttf --text-file=assets/fonts/noto-sans-kr-map/chars.txt
              --flavor=woff2 --layout-features=* --output-file=assets/fonts/noto-sans-kr-map/NotoSansKR-map.woff2
          (fontTools 4.68 + brotli, dev only)
Use       app/map/map2dView.ts registers it with the FontFace API under the
          family name "IVI Map Noto Sans KR", used only by the 2D map labels
          (config/map-v2.json labels2d.font). The app UI keeps its own font
          stack ("Noto Sans KR" from the system), so the UI is not affected.
