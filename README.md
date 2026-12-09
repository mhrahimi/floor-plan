# Floor Planner

A simple floor plan drawing tool that runs entirely in the browser. There's no build step and there are no external libraries. It's an installable app (PWA): add it to your home screen, dock or desktop, and it works offline.

## Features

- **Walls**: a new, empty drawing opens ready to draw walls: click corner to corner. While drawing, type an exact length (`3.5`, `350cm`, `12'6"`) and press Enter. The **Walls / Room** switch at the top changes between drawing walls and dragging out whole rooms, and **Done** (or `Esc`) stops drawing.
- **Change a wall's length**: click or tap a length on the plan and type a new one (or select a wall and press Enter, or use the panel). The right-hand end of the wall moves (the lower end of an upright wall). If the wall at that end turns a corner, it slides along too, so a rectangular room stays rectangular and doors stay where they were.
- **Rooms**: drag a rectangle and walls are built around it, or type a size like `4 x 3`. To turn a space you've already enclosed into a room, click inside its walls; closing a loop of walls adds a room too. New rooms are named Room 1, Room 2 and so on, with no box popping up: to rename one, select it and click its name, double-click it, or type in the panel. Every room shows its area.
- **Doors and windows**: single, double and sliding doors, windows, and open doorways. They snap onto walls and cut the opening. You can flip the swing or hinge side and set the exact distance from either end of the wall. Each door can be **open, half open or closed** (Position, in the panel): a swinging door's leaf turns to 90°, 45° or shut on the plan and in 3D, a sliding door slides all the way, halfway or stays shut, and a closed door stops you in Walk.
- **Heights**: each drawing has a ceiling height and default door, window and window-sill heights (2.5 m, 2.1 m, 1.2 m and 0.9 m; 8', 6' 8", 4' and 32" in feet and inches), set under *Heights* in the panel when nothing is selected. Select a room to give it its own ceiling height (its volume is shown too), a door or open doorway to set its height, or a window to set its width, height and sill height (how high it starts above the floor). Select several to set them all at once. Anything without its own height follows the drawing's.
- **Stairs and objects**: straight and spiral stairs, columns, kitchen and bath fixtures (a kitchen sink with two bowls, and a single sink with one), furniture (including a chair on its own, a bookshelf, a beanbag and a leafy floor plant in a planter, as tall as you set it), and an *Office and media* section with a TV, whiteboard, workbench, file cabinet and printer. A TV or whiteboard can hang on the wall or stand on its own: choose in the bar at the top while placing it, or under *Mounting* in the panel. A printer placed on a desk, table or counter sits on it in 3D. You can move, rotate, mirror, resize and label everything.
- **Fitting objects**: while you place, move or resize an object, its edges snap flush against walls and against the edges of other objects, with a dashed line showing what it lined up with. Things that usually stand against a wall (beds, sofas, desks, bookshelves, kitchen units, TVs, whiteboards, cabinets) turn to back onto the nearest wall as you place them; `Q` and `E` turn them from there. Hold `Alt` (`Option` on a Mac) to place or move freely, or untick *Snap* under View to turn snapping off.
- **People for scale**: standing, walking, sitting and wheelchair figures, in a male or a female style (pick one with the switch next to *People* in the library). A man starts at 1.75 m (5' 9") and a woman at 1.63 m (5' 4"). Select a person to change their pose, style or height, and their footprint follows. They show in 3D too, and can be left out of PNG exports and the 3D view.
- **Dimensions**: wall lengths are shown automatically. The dimension tool measures between any two points, and one click adds overall dimensions.
- **Units**: metres, centimetres, millimetres, feet and inches, or inches. Switching units at any time just changes how lengths are shown.
- **Saving**: drawings are saved by name on the device, and the open drawing is autosaved. Saved drawings can be opened, renamed, duplicated or deleted.
- **Import and export drawings**: *Export → Drawing file* downloads a `.floorplan` file, and *Import* (or dropping the file onto the page) adds it back to your drawings on any device. *Export → All saved drawings* puts every drawing in one file. Older `.json` backups still import.
- **Export as PNG**: choose Small, Medium or Large (1200, 2400 or 4000 px on the long side) and a white or transparent background. You can also turn the title and scale bar, room names, areas and colours, wall lengths, dimension lines, furniture and grid on or off. A live preview shows the result. Download it, or copy it straight to the clipboard.
- Also exports SVG and print/PDF.
- **Apple Pencil**: once the Pencil touches the screen, the Pencil draws and edits, and your fingers only pan and pinch to zoom, so a resting palm won't draw anything. Draw a wall with one Pencil stroke or tap from corner to corner, then tap **Finish**. Without a Pencil, fingers draw as usual. You can turn this off in the panel under View.
- **3D view**: switch to 3D in the bottom-left corner of the canvas to look at the plan in 3D, with room colours, wall finishes, doors, windows, stairs and furniture, and walk through it at eye level. See below.
- **Installable and offline**: after the first visit, the app opens and works with no connection. New versions you deploy show up the next time it's opened online.
- Undo and redo, snapping (hold Alt to turn it off), keyboard shortcuts (press `?` in the app), and touch support with pinch to zoom.

## 3D view

Use the **Plan / 3D** switch in the bottom-left corner of the canvas.

- **Overview**: drag to turn the model. To move, right-drag, Shift-drag or use two fingers; the ground follows your pointer. Scroll or pinch to zoom toward the pointer (trackpad pinch works in Safari too), and double-click or double-tap a spot to glide in on it. Arrow keys turn, `W` `A` `S` `D` move, `+` and `-` zoom, `0` resets, and `Esc` goes back to the plan.
- **Walk**: walks you through the rooms at eye level (1.6 m). Click or tap the floor to walk there, drag to look around, scroll or pinch to step forward or back, or use the keys: `W` / `↑` forward, `S` / `↓` back, `A` `D` step sideways, `Q` `E` / `←` `→` turn (hold Shift to hurry), `0` back to the whole plan. Walls and windows stop you; doorways let you through. `Esc` or **Overview** takes you back out.
- **Picks up where you left off**: going back to the plan and into 3D again returns you to the same view, walking or not.
- **Settings** (bar at the top of the 3D view): **Overview / Walk**, show or hide furniture, people and room names, Reset view, Top view, **Save image**, which saves a PNG of the current view, and **Render**.
- **Moving furniture in 3D**: **Move** in the 3D bar (or `M`) lets you rearrange objects right in the 3D view. Drag one and it slides over the floor, with the point you grabbed staying under the pointer; it snaps against walls and other objects just as on the plan (`Alt`/`Option` moves it freely, `Shift` keeps it in line), and things that stand on furniture, like printers, decor, a vise or a drill press, land on whatever you drop them on. While you drag, the object is drawn on its own over the rest, so it stays smooth in big plans. Click an object to select it (outlined in blue; the one under the pointer gets a grey outline and its name): `Q` and `E` turn it (`Shift` for 15°), `F` mirrors it, `Delete` removes it, `Ctrl`+`D` duplicates it, and the side panel changes its size, height, chairs and the rest. Each move is one undo. Dragging anywhere else still looks around; in Walk, clicking the floor still walks you there. `Esc` puts back an object mid-drag, then lets go of the selection, then stops moving. On a phone, drag an object with one finger to move it and tap it to select it.
- **Materials**: furniture is drawn in its materials: wood (desks, tables, chairs, beds, wardrobes, shelves, stairs, doors) with its grain running along each part and up the legs, fabric with a fine weave on sofas, beds, cushions and chairs, brushed metal on handles, legs, cabinets and machines, and stone worktops. They're worked out on the graphics card from where each point is, so they need no image files, and fade to an even tone in the distance so they don't shimmer. Renders use them too.
- **Painting in 3D**: **Paint** in the 3D bar (or `P`, or Paint in the toolbar) paints walls right in the 3D view, with the same palette as on the plan. Click the side of a wall: the face under the pointer lights up in the brush's colour, labelled with the room it faces, and a wall that runs past several rooms is done a room at a time (or a column at a time, with **By column**). Click a door to paint it or put a panel on it. In Overview, clicking a room's floor does every wall facing into it; in Walk, clicking the floor still walks you there. Shift-click does both sides, Alt-click or **Pick up** copies a wall's finish, each click is one undo, and dragging still looks around. `Esc` stops painting. Painting on the plan carries on when you switch to 3D, and the other way round.
- **Render**: turns the current view into a photo-like picture. The sun casts soft shadows, daylight comes in through the windows, room lights glow on the ceiling, and light bounces off walls and floors, picking up their colours. Pick the time of day: **Morning** (low, warm sun), **Midday** (high sun, bright sky), **Evening** (low orange sun, room lights on) or **Night** (dark outside, room lights on). The picture sharpens over a minute or two, with a progress bar; **Stop** keeps it as it is, and **Save image** saves it as a PNG (up to 1600 pixels on the long side, depending on how many cores the device has; up to 1200 on phones). In Walk, renders have ceilings and a light in each room (one for about every 14 m² of floor), so they look like a photo taken in the room. A plan doesn't say which way is north, so the sun is placed to suit the view: to one side and a little behind you. `Esc` closes the render and goes back to the 3D view. It runs on the computer's processor in the background (every core but one, up to eight), so the page stays responsive; if background workers aren't available it renders on the page itself, more slowly.
- **What it shows**: each stretch of wall rises to the ceiling height of the room next to it (the taller one where two rooms meet, the drawing's ceiling height where there's no room). Openings are cut out at their own heights: doors are shown open, with casings and lever handles, and windows have framed glass from the sill to the top of the window, with a sill board on each side. A window taller than its wall stops at the top of the wall. Rooms show their floor colour, and stairs climb to the ceiling of their room, with treads, balusters and a handrail.
- **Heights of objects**: every object that can sensibly vary has a typical height you can change in the panel (a standing desk, a taller bookshelf, a lower sofa, a higher worktop), with a link back to the typical height. Wall shelves, TVs, whiteboards, pegboards and your own objects also have a height off the floor. Taller bookshelves get more shelves and taller file cabinets more drawers; a desk's chair stays the same. Printers and 3D printers stand on the desk, table, counter or bench under them, at its height.
- **Custom objects**: a library section with a Bambu Lab H2C and an Anker M5 3D printer (at their real sizes, 492 × 514 × 626 mm and 502 × 438 × 470 mm), wall shelves, a pegboard on the wall or on a stand, and:
  - **Oval conference table** (2.4 × 1.2 m top, 3 × 1.8 m with its eight office chairs), on two panel pedestals.
  - **L-shaped desk** (1.6 × 1.6 m, 60 cm deep), with a monitor in the corner and a chair facing it; Mirror puts the return on the left.
  - **Console table** (120 × 35 cm, 80 cm high), slim legs and a low shelf.
  - **Decor**: minimal pieces in three styles, two vases with a branch, a stack of books with a ball and a slim vase, or a bowl of three; they sit on the table, desk, counter or cabinet under them.
  - **Mini fridge** (48 × 50 × 85 cm) and **water cooler** (top-loading, with its bottle, 1.4 m).
  - **Tool chest** (a rolling cabinet with a chest on top, 66 × 46 × 137 cm; taller ones get more drawers), **shop cabinet** (91 × 46 × 183 cm, two doors), **drill press** (floor-standing, 1.65 m; on a bench it's a 90 cm benchtop one) and **bench vise** (it sits on the bench).
  - **Floor lamp** (Plalum arc lamp, 1.51 m, matte black: a weighted round base, a neck arching forward and a bell shade aimed down; it lights up evening and night renders) and **Nespresso Vertuo Pop+** (Deluxe, matte black and gold, 21.9 × 36.5 × 26.5 cm, with its water tank at the back; it sits on the counter, table or desk under it).
  - **Wall graphics (SVG)**: **Add SVG** puts an SVG (a logo, artwork, a sign, a decal) flat on a wall, facing into the room, its middle at eye level. Set its width or height (it keeps its proportions), its height off the floor and how far it stands off the wall, or replace the SVG. In 3D and in renders it is drawn sharp, with see-through parts showing the wall behind; Move in 3D slides it along its wall (Alt: anywhere). Each SVG gets its own tile, kept in this browser; exported drawing files carry the pictures. Scripts, event handlers, links and embedded content are stripped when an SVG comes in, and it is only ever shown as a picture.
  - **Ladder bookcase** (Zipcode Design Loucks, black, 70 in tall, 21⅝ in wide, 14 in deep): two rails leaning from the floor to the wall, five shelves with raised edges 13 in apart, 6 to 14 in deep from the top down, and a third leg under the bottom shelf.
  - **Storage rack** (Mastercraft adjustable 5-shelf, 48 × 24 × 72 in): black steel angle posts with keyhole slots, beams front, back and at the ends, and five grey laminated boards from just off the floor to the top. Made taller or shorter, it keeps its five shelves evenly spaced.
  - **Adjustable workbench** (VEVOR, 61 × 20 in): a butcher-block top on a black steel frame, legs that telescope from 27.1 to 36 in (69 to 91 cm; it starts at 36 in), rails at the ends, levelling feet, and a power strip with four outlets and two USB ports on the front. Printers, the vise and lamps stand on it.
  - **Napa table** (OSP Napa racetrack conference table, 95 × 44 in, 29 in high): a 1½ in laminate top with a triple-groove edge, on two panel legs with a modesty panel between them. *Size* in the panel switches between the 8 ft table (seats eight) and the 6 ft one (71 × 35 in, seats six), and *Finish* between Espresso, Mahogany and Urban Walnut. It comes with office chairs or without; with them it takes up 2.99 × 1.69 m.
  - **ALEX drawer unit** (IKEA, with drop-file storage, white, 36 × 58 × 70 cm): three shallow drawers over a deep one for hanging files, each with a scooped grip in its top edge. Things stand on it.
  - **Table lamp** (IKEA MARKFROST / MOLNART, 26 cm): a black marble base 8.7 cm across and an ellipse bulb 15 cm across, in iridescent glass with an orange spiral filament. It stands on the desk, table, counter, bench or cabinet under it, and lights up evening and night renders from its bulb.
  - **Rolling tool chest** (VEVOR 2-in-1, 20.9 × 11 × 40.9 in, black steel): a top chest with a lift-up lid and four drawers on a rolling cabinet with a drawer over a door, aluminium pulls, a lock bar, four casters and a screwdriver rack on its left end (23.6 in wide with the rack). Things stand on its lid.
  - **60-drawer organizer** (VEVOR, 15 × 6.3 × 18.5 in): a black case with an orange frame and ten rows of six clear drawers. *Mounting* in the panel hangs it on the wall (120 cm off the floor to start with) or stands it on the bench, desk or cabinet under it.
  - **Projector screen** (SPECSTAR 84 in motorized, 16:9): a white case 83.9 in long with end caps, and a matte white picture 73.2 × 41.1 in with black borders and a black drop above it. *Screen* in the panel pulls it down or rolls it up; it starts with its case 2.4 m up and the bottom of the screen 106 cm off the floor.
  - **L standing desk** (Grandder, 63 × 55 in, both sides 24 in deep): two rustic brown boards spliced at the corner (the seam dashed on the plan) on a black frame of three lifting columns with feet and a keypad. It starts at sitting height, 74 cm; set Height anywhere from 70 to 116 cm (28 to 45.6 in) and the columns rise with it. It comes with an office chair in the corner or without, and Mirror puts the return on the other side.

  New object makes your own: name, shape (box, rounded or cylinder), colour, size, height and height off the floor, and whether it lines up against walls. Your objects are kept in this browser for every drawing; each placed object carries its own copy, so a drawing looks the same wherever it's opened. Edit… (while placing) changes one in the library or removes it, and selecting a placed one lets you add it to your library or update the library's version.
- **With chairs or without**: the dining table, round table, desk, conference table, Napa table, L-shaped desk and L standing desk come with chairs or without. Choose **With chairs** or **No chairs** in the bar while placing one, or under **Chairs** in the panel. Width and depth are the whole footprint, and the panel also shows the other size: the table on its own, or what it takes up with its chairs. Switching keeps the top where it is and the same size, and the plan and 3D follow. Drawings from before keep their chairs.
- **Paint tool (P)**: one tool puts paint, patterns, panels and wallpaper on walls. Choose **Paint** in the toolbar (or press P); the panel on the right becomes the palette: paint colours and patterns (brick, concrete block, wood panels, shiplap, tiles, stripes), every panel and wallpaper, and **Remove**. Pick one, then click a side of a wall: the side under the pointer lights up in that colour, labelled with the room it faces. A wall that runs past more than one room is done a room at a time: the part in the room you point at, up to the wall between the rooms, and if that wall is moved later the paint follows it (in an open plan with no wall between rooms, the room's edge is used). Drag along walls to do several in one stroke, click inside a room to do every wall facing into it, and hold Shift for both sides of a wall. **Remove** takes things off; the four choices under **Remove** at the top of the palette say what: **Top layer** (a panel or wallpaper, or the paint where there's none), **Panel or wallpaper** (the paint underneath stays), **Pattern** (the colour stays, plain, even over the drawing's own pattern) or **Everything** (back to a bare wall; a door back to wood). It works on sides, columns, whole rooms, both sides with Shift, doors, and in 3D. Alt-click (Option-click on a Mac), or **Pick up** in the bar, copies a wall's finish onto the brush. Each stroke is one undo; Esc or **Done** goes back to Select.
- **Whole wall or by column**: **Apply to** in the palette chooses. **Whole wall** does a side (a room's part of it) at a time; **By column** does one column at a time. The side is cut into columns from where it starts, each as wide as the panel or wallpaper on the brush, so they line up with its seams (paint and **Remove** use the width of the last panel chosen). **Column width** sets any other width. The label by the pointer says which column it is (for example *column 2 of 5*); drag along a wall to do several, and neighbouring columns with the same finish join up. Works on the plan and in 3D.
- **Painting doors**: doors and double doors take paint, patterns, panels and wallpaper too. With Paint on, click the door on the plan (in its opening or on the floor its leaf sweeps) or the door itself in 3D. The finish goes on both faces of the leaf, the plan shows the leaf in its colour, **Remove** takes it off, and **Pick up** copies it. Select a door to see its finish and clear it. Doors you haven't painted stay wood.
- **Each side of a wall has its own finish**: paint, with a panel or wallpaper over it, all the way up or part way (choose **Part way up** in the palette before you click; the Mirage wainscot starts at its own 32 in). On the plan, each half of a wall shows its side's colour and pattern, and a panel shows as a strip of its colour along that face; sides you haven't painted stay dark as before. In 3D, each face of a wall has its own colour and pattern, and panels are built on it. Select a wall to see what's on each side (or on each room's part of it), how much area a panel covers and how many panels or packs that is (with 10% for cutting), and to clear a side. With nothing selected, the panel adds up every panel and wallpaper the drawing uses, and **Walls** sets the colour and pattern of every side you haven't painted. Drawings made before this keep their finishes: a wall's old colour goes on both sides, and its old panel on the side it was on (on the same stretch, if it covered only part of the wall). **Split in two** gives each half the paint and panels that were on it.
- **Your own paint colours**: the **+** after the colour swatches saves a paint colour by brand, name and code (for example Benjamin Moore Chantilly Lace OC-65) with its hex value. It joins the swatches in all your drawings in this browser.
- **Wall panels and wallpaper**: twenty-seven products come with the app (twenty-two panels and five backsplash tiles), with the sizes, colours, construction and price each shop listed on 30 Nov 2026: the ones you linked, then four more chosen as the best of the rest of the wall panel research for value and quality, marked as such in the palette:

  | Brand | Panel | Shop |
  |---|---|---|
  | MURdesign | Decora Teak (printed, 48 × 96 in) | Home Depot |
  | MURdesign | Shiplap, Primed White (48 × 97 in) | Home Depot |
  | MURdesign | Mirage Wainscot, Primed White (48 × 32 in) | Home Depot |
  | MSI | Modern Slat, Blonde (24 × 24 in) | Home Depot |
  | YU LI 3DH | PVC Slat, Oak (15.75 × 118 in) | Amazon.ca |
  | AKUMAX | Extra-Thick Slat, Classic Oak (23.6 × 47.2 in) | Amazon.ca |
  | STICKEEP | 3D Wood Slat, Brown (12 × 120 in) | Amazon.ca |
  | Art3d | Acoustic Slat, Toasted Coconut (23.6 × 47 in) | Amazon.ca |
  | WOWSTAR | PVC Slat, Walnut (15.74 × 48 in) | Amazon.ca |
  | Artika | Sonolok, Oak & Black (23.6 × 23.6 in) | Costco |
  | Home Decorators | Geometric Acoustic, Blonde (23.6 × 23.6 in) | Home Depot |
  | Home Decorators | Acoustic Slat, Teak (23.6 × 23.6 in) | Home Depot |
  | WOWSTAR | 3D Slat Tiles, Antique Copper (19.7 × 19.7 in) | Amazon.ca |
  | Art3d | Diamond 3D Tiles, Matt White (11.8 × 11.8 in, 0.8 in deep) | Amazon.ca |
  | Art3d | Crossing Lines Tiles, Black (19.7 × 19.7 in) | Amazon.ca |
  | Art3d | Crossing Lines Tiles, White (19.7 × 19.7 in; no price, as Amazon.ca listed only the black) | Amazon.ca |
  | Art3d | Subway Backsplash, White with Grey Grout (12 × 12 in peel-and-stick sheets of 3.5 × 2 in tiles; no price, as Amazon.ca listed it as unavailable) | Amazon.ca |
  | Art3d | Bamboo Panel, Carbonized (48 × 96 in) | Amazon.ca |
  | Artika | Sonofold, Oak & Black (23.6 × 96 in), **Best value** | Costco |
  | TONOR | Acoustic Slat, Oak (23.6 × 47.2 in), **Top rated** | Amazon.ca |
  | Zenwood | Heritage, White Oak (22.5 × 96 in), **Premium** | Ceramed |
  | HDG | Weathered Hardwood Boards (3 7/8 in × 4 ft), **Real wood** | Home Depot |
  | Mureno | Marble Grey Oblong (10 × 11.25 in peel-and-stick sheets: a linear mosaic of marble, brushed silver and grey strips) | Home Depot |
  | Mureno | Glass Grey Hex (10 × 11.25 in sheets of domed marble hexagons) | Home Depot |
  | StyloVue | Subway, Glossy White with Dark Grey Grout (3 × 6 in tiles, 100 to a pack) | Amazon.ca |
  | Art3d | Subway 3 × 6, Glossy White (102 to a pack) | Amazon.ca |
  | Art3d | Thick Subway Sheets, White with Black Grout (12 × 12 in sheets of 4 × 2 in tiles) | Amazon.ca |

  The last five, peel-and-stick backsplash tiles, were added with their prices on 2 Dec 2026. In 3D the two Mureno mosaics have a drawn colour for every strip or hexagon (white or grey marble with its veins, brushed metal, plain grey), domed or rounded at the edges, and the subway tiles have their own grout widths and colours. The wall's panel counts single tiles as tiles and sheets as sheets.

  In 3D, acoustic slats are real slats standing off their felt, and grooves, boards (loose boards staggered, each its own tone), raised panels, faceted tiles, bamboo strips and wood grain are drawn on the surface, with a seam where one panel meets the next. The Art3d diamond tiles are drawn from the product photo: twelve pyramids of different sizes per tile, 1.8 cm deep, lit by the room's light; the crossing-lines tiles have their raised bars traced the same way, and the subway backsplash has glossy tiles with rounded edges in rows half a tile apart, with matt grey grout between them. Doors keep their casings clear, windows their sill boards, and a wall ending against a panelled one breaks the panels there.
- **Importing panels and wallpaper**: in the Paint palette, **Import a panel** makes your own from a style (slats on felt, peel-and-stick slats, printed, shiplap, loose boards in mixed tones, raised-panel wainscot, geometric slats, ridged triangle tiles, faceted tiles, bamboo, subway tiles with their tile size, grout colour and grout width, a linear mosaic of strips with their height and length, or a hexagon mosaic with its size across the flats and its share of grey-veined tiles), its size, thickness, colours, slat and gap widths, relief, direction, wood grain and surface, with a live preview. **Import wallpaper** takes a picture of one repeat of a pattern (or a straight-on photo of a panel) and how big that piece is on the wall; it's repeated at that size in 3D. **Make my own version** on a chosen product starts your own copy of it. Your own are kept in this browser for all drawings; each drawing that uses one carries a copy, and exported drawing files carry their pictures. **Export yours** and **Import a file** move them to another browser.
- **Objects**: furniture is modelled to typical sizes (a sofa seat about 45 cm up, a dining chair seat about 47 cm, worktops at 90 cm, a desk at 76 cm), with rounded cushions, tapered legs, drawer and door fronts with handles, sinks and baths sunk into their tops, taps, burners and grates, and people with rounded limbs. Soft shadows where things meet the floor, and a little shading along the foot of each wall, help them sit in the room. Plans with a lot of objects are drawn with a little less detail so they stay quick.
- **Apart from painting and moving furniture, it shows your drawing; it doesn't edit it.** Other editing shortcuts don't work while it's open. Edits made in the side panel, and undo or redo, show up in 3D straight away. Picking a drawing tool switches back to the plan.
- **How renders work**: the 3D view's own drawing code first works out, for each pixel, what's there: its colour, which way it faces and how far away it is (and any window glass in front). Then background workers trace rays from those points to the sun, to the sky through each window and to the room lights (and the floor and table lamps), and follow the light as it bounces twice off other surfaces, with a little extra for the bounces after that. Each pass adds one more ray per pixel at a slightly different spot inside it, which also smooths the edges. The light that comes straight from the sun, sky and lamps, the light that bounced, and reflections are each cleaned of noise on their own, without blurring across edges, and the result is toned like a photo: the exposure is set from the picture, highlights roll off softly, and white balance is corrected partway, so mornings stay warm and lamplight cosy.
- **It stays out of the way.** `view3d.js` is only downloaded the first time 3D is opened, so the editor starts just as fast as before. If the 3D view can't run (for example the browser has WebGL turned off), it says so and the plan carries on normally.

## Files

| File | What it is |
|---|---|
| `index.html` | The whole app |
| `manifest.webmanifest` | App name, icons and colours used when it's installed |
| `sw.js` | Service worker that makes it work offline |
| `view3d.js` | The 3D view, loaded only when 3D is opened |
| `icons/` | App icons (Android, iPhone/iPad, desktop, favicon) |
| `screenshots/` | Previews shown in Chrome's install dialog |

## Put it on GitHub Pages

1. Create a new repository on GitHub, for example `floor-planner`.
2. Upload **everything** in this folder to the root of the repository, keeping the `icons` and `screenshots` folders. The easiest way is to drag the files and both folders onto the repository's "Add file → Upload files" page.
3. Go to **Settings → Pages**. Under "Build and deployment", set **Source** to *Deploy from a branch*, then choose the `main` branch and the `/ (root)` folder. Click **Save**.
4. After a minute the site is live at `https://<your-username>.github.io/floor-planner/`.

All paths are relative, so it works at any repository name or at the root of a custom domain.

## Try it on your computer before deploying

Offline support and installing only work when the app is served over `http://localhost` or `https://`, not when `index.html` is opened directly as a file. To test it the way GitHub Pages will serve it:

```sh
cd floor-planner        # this folder
python3 -m http.server 8000
```

Then open <http://localhost:8000/> in Chrome or Edge. The Install button appears in the top bar after a moment. To check offline mode, open DevTools → Application → Service workers, tick **Offline**, and reload.

Opening `index.html` directly still works for drawing; it just won't install or cache itself.

## Installing the app

- **Chrome or Edge (Windows, Mac, Linux, Android)**: use the **Install** button in the top bar, or the install icon in the address bar.
- **iPhone and iPad**: open the site in Safari, tap **Share**, then **Add to Home Screen**.
- **Safari on a Mac**: choose **File → Add to Dock**.

## Publishing updates

- Changes to `index.html` and `view3d.js` reach users the next time they open the app while online. There's nothing else to do.
- If you change the icons or `manifest.webmanifest`, also change `VERSION` in `sw.js` (for example `'v1'` → `'v2'`). The app then replaces its offline copy and removes the old one.

## Where drawings are stored

Drawings stay on the device where they were made. Nothing is uploaded anywhere.

- A drawing saved on your laptop won't appear on your phone. To move one, use **Export → Drawing file**, then **Import** it on the other device.
- **iPhone and iPad keep Home Screen apps separate from Safari.** Drawings made in Safari don't appear in the installed app, and the other way round. To bring drawings over, open the site in Safari, choose **Export → All saved drawings**, then **Import** that file in the Home Screen app. The app shows a reminder about this when it's first opened from the Home Screen.
- In the Home Screen app on iPhone and iPad, exports open the share sheet (Save Image, Save to Files, AirDrop), because file downloads don't work reliably there.
- Clearing the browser's site data deletes saved drawings, so use **Export → All saved drawings** now and then as a backup.
- On GitHub Pages, every repository under `<username>.github.io` shares the same storage. The app prefixes its keys with `floorplanner.` so it won't collide with other projects.
