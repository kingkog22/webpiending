## 3D room rules
- The 3D character is assembled from per-slot part registries in src/components/room/Character.tsx — lets a future customization screen swap hair/expression/accessories independently.
- Rooms have two modes via Room3D `editable`: living mode (clicks drive the character) vs 꾸미기 mode (clicks only select/drag furniture) — shared rooms reuse the same prop once decorate permissions exist.
- Room shell look (wall/floor textures, lights, theme effects) comes from THEME_STYLES in Room3D.tsx, keyed by the colors.id theme id; non-theme color ids reuse the basic look with the user colors — so room visuals never touch theme data or purchases.
- Immersive theme surroundings (sky dome, particles, fog, glow) live in src/components/room/ThemeBackdrop.tsx BACKDROPS keyed by theme id, placed outside the room footprint with raycast disabled and keyed remount on theme change — so effects never affect clicks/pathing/collision and never duplicate.
