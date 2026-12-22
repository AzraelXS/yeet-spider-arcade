// climb · kitchen: the level, in centimetres, at the sizes of the real things. Every solid is both what you see and
// what you stick to; decor is only drawn (door seams, toaster slots, labels, the coffee in the mug).
//   cup {c, r, h, t, f}: a hollow upright cylinder, open at the top (the mug): walls t thick, a floor f thick (sdf.js)
// Next to a 1.3 cm spider: a sugar cube is 1.6 cm, the mug 9.5 cm tall, the counter 91 cm, the ceiling 2.4 m.
(function (YS) {
  const X = 210, Z = 155, H = 240, W = 15; // a 4.2 x 3.1 m kitchen with a 2.4 m ceiling; walls 15 cm thick
  const C = {
    floor: [0.5, 0.42, 0.34], wall: [0.42, 0.52, 0.55], ceil: [0.6, 0.6, 0.57], cab: [0.28, 0.4, 0.44], top: [0.74, 0.71, 0.66], wood: [0.5, 0.31, 0.18],
    steel: [0.6, 0.64, 0.68], red: [0.78, 0.2, 0.16], yellow: [0.95, 0.75, 0.2], orange: [1, 0.5, 0.12], green: [0.4, 0.62, 0.25], dark: [0.15, 0.16, 0.18], cream: [0.9, 0.86, 0.76], blue: [0.25, 0.42, 0.7],
    white: [0.93, 0.93, 0.9], tile: [0.86, 0.88, 0.86], clay: [0.72, 0.38, 0.24], leaf: [0.26, 0.55, 0.28], apple: [0.75, 0.12, 0.1], banana: [0.98, 0.84, 0.3],
    coffee: [0.24, 0.14, 0.08], ring: [0.3, 0.3, 0.31], cookie: [0.78, 0.55, 0.3], sky: [0.62, 0.8, 0.95], paper: [0.97, 0.96, 0.92], brass: [0.85, 0.65, 0.3],
  };
  const box = (x0, y0, z0, x1, y1, z1, col, o) => ({ type: 'box', min: [x0, y0, z0], max: [x1, y1, z1], col, o });
  const cyl = (x, y, z, r, h, col, o) => ({ type: 'cyl', c: [x, y, z], r, h, col, o }); // upright; (x, y, z) = centre of its base
  const cup = (x, y, z, r, h, t, f, col, o) => ({ type: 'cup', c: [x, y, z], r, h, t, f, col, o }); // hollow, open at the top
  const sph = (x, y, z, r, col, o) => ({ type: 'sph', c: [x, y, z], r, col, o });
  const cap = (a, b, r, col, o) => ({ type: 'cap', a, b, r, col, o });
  const chain = (pts, r, col, o) => pts.slice(1).map((b, i) => cap(pts[i], b, r, col, o)); // a bent rod: a handle, a banana
  // a chair, 45 cm wide and 40 deep: seat 46 cm up, and a back of two posts and a rail to climb through, its top 78 up.
  // (x, z) = the middle of its back's rail; dir: the way its seat faces along z (1 or -1). The legs and posts stand
  // 3 mm in from the seat's and the rail's edges, and end inside them: flush, their faces fought over the same planes
  // and flickered (as the trolley's legs did)
  const chair = (x, z, dir) => {
    const part = (x0, y0, z0, x1, y1, z1) => box(x + x0, y0, dir > 0 ? z + z0 : z - z1, x + x1, y1, dir > 0 ? z + z1 : z - z0, C.wood);
    const post = (px, pz, y0, y1) => part(px - 1.7, y0, pz - 1.7, px + 1.7, y1, pz + 1.7);
    return [part(-22.5, 42, -2, 22.5, 46, 38), part(-22.5, 66, -2, 22.5, 78, 2),
      ...[-20.5, 20.5].flatMap(px => [post(px, 0, 0, 43), post(px, 36, 0, 43), post(px, 0, 45, 67)])];
  };
  const STEEL = { spec: 0.8 }, SHINY = { spec: 0.9 };
  // the mug: 8.4 cm across, 9.5 cm tall, walls 4.5 mm thick, filled with coffee up to 1.3 cm under its rim
  const MUG = { c: [30, 75, 45], r: 4.2, h: 9.5, t: 0.45, f: 0.8 };
  MUG.ri = MUG.r - MUG.t; MUG.coffee = MUG.c[1] + MUG.h - 1.3;

  const solids = [
    // the room: tiled floor, painted ceiling, walls, and a skirting board to walk along
    box(-X, -W, -Z, X, 0, Z, C.floor, { chk: 3 }),
    box(-X, H, -Z, X, H + W, Z, C.ceil, { e: 0.35, chk: 5 }),
    box(-X - W, -W, -Z - W, -X, H + W, Z + W, C.wall, { e: 0.28, chk: 6 }), box(X, -W, -Z - W, X + W, H + W, Z + W, C.wall, { e: 0.28, chk: 6 }),
    box(-X, -W, -Z - W, X, H + W, -Z, C.wall, { e: 0.28, chk: 6 }), box(-X, -W, Z, X, H + W, Z + W, C.wall, { e: 0.28, chk: 6 }),
    box(-X, 0, -Z, -X + 1.5, 10, Z, C.cream), box(X - 1.5, 0, -Z, X, 10, Z, C.cream), box(-X, 0, Z - 1.5, X, 10, Z, C.cream),

    // the counter along the back wall: kickboard, cupboards, a stone worktop 91 cm up (either side of the cooker), drawer handles
    box(-X, 0, -Z, 100, 10, -100, C.dark), box(-X, 10, -Z, 100, 87, -95, C.cab), box(-X, 87, -Z, -150, 91, -92, C.top), box(-90, 87, -Z, 102, 91, -92, C.top),
    box(-X, 91, -Z, 100, 145, -Z + 1, C.tile, { chk: 4, e: 0.2 }), // a centimetre of tiles behind it
    ...[-180, -60, 0, 65].map(x => box(x - 7, 78.4, -95, x + 7, 79.6, -92.6, C.steel, STEEL)),
    // upper cupboards (with two door handles) and an open shelf of jars
    box(-196, 145, -Z, -56, 215, -120, C.cab), box(-131, 148, -120, -129.8, 162, -117.6, C.steel, STEEL), box(-122.2, 148, -120, -121, 162, -117.6, C.steel, STEEL),
    box(-30, 150, -Z, 90, 153, -130, C.wood),
    cyl(-10, 153, -143, 5, 16, C.cream), cyl(-10, 169, -143, 5.3, 2, C.wood),             // flour jar and its lid
    cyl(15, 153, -143, 4, 12, C.blue, SHINY),                                              // tea tin
    cyl(35, 153, -143, 3.5, 8, C.orange, { spec: 0.5 }), cyl(35, 161, -143, 3.7, 1.5, C.brass, STEEL), // honey
    cyl(55, 153, -143, 2.2, 9, C.red), cyl(61, 153, -143, 2.2, 9, C.green), cyl(67, 153, -143, 2.2, 9, C.yellow), // spices
    // the fridge: 70 cm wide, 1.8 m tall, freezer on top, two handles, a magnet holding up a drawing
    box(120, 0, -Z, 190, 180, -90, C.steel, STEEL),
    box(124, 60, -90, 127, 115, -86, C.dark), box(124, 130, -90, 127, 170, -86, C.dark),
    box(155, 102, -89.5, 159, 106, -88.3, C.red),

    // the cooker, in the run of counter: a 60 cm oven with a black glass hob on top, level with the worktop, four
    // burner rings on it (cooker.js lights them), a panel along the back with the switch for them, a door with a
    // window and a handle, and a slim hood under the cupboard above. A red kettle sits on the back right ring
    box(-150, 0, -Z, -90, 87, -93, C.steel, STEEL), box(-150, 87, -Z, -90, 91, -92, C.dark, { spec: 0.9 }),
    box(-150, 91, -Z, -90, 99, -149, C.steel, STEEL),
    ...[[-135, -107, 8], [-105, -107, 6], [-135, -136, 6], [-105, -136, 7]].map(([x, z, r], i) => cyl(x, 91, z, r, 0.3, C.ring, { burner: i + 1, spec: 0.3 })),
    ...chain([[-144, 76, -93], [-144, 76, -89.5], [-96, 76, -89.5], [-96, 76, -93]], 0.7, C.steel, STEEL), // the oven door's handle
    box(-150, 138, -Z, -90, 145, -128, C.steel, STEEL),                                    // the hood
    cyl(-105, 91.3, -136, 8.5, 17, C.red, SHINY), sph(-105, 109.3, -136, 1.6, C.dark),     // the kettle, its knob,
    cap([-97, 97, -136], [-91, 104, -136], 1.4, C.red, SHINY),                                // its spout
    ...chain([[-110, 108.3, -136], [-110, 115, -136], [-100, 115, -136], [-100, 108.3, -136]], 1.1, C.dark), // and handle

    // on the worktop (91 cm up), left to right
    box(-185, 91, -140, -159, 110, -122, C.steel, STEEL), box(-159, 95, -133, -156, 97, -129, C.dark), // toaster and its lever
    cyl(-70, 91, -125, 12, 6, C.white, { spec: 0.4 }),                                       // fruit bowl:
    sph(-74, 101, -128, 4, C.orange), sph(-64, 101, -121, 4, C.green), sph(-66, 100.8, -131, 3.8, C.apple, { spec: 0.6 }),
    ...chain([[-81, 99.5, -116], [-74, 98.8, -112], [-65, 99.2, -111], [-58, 100.6, -114]], 1.8, C.banana),
    box(-35, 91, -150, -16, 121, -143, C.yellow),                                            // cereal box
    box(5, 91, -140, 40, 93, -115, C.wood),                                                  // cutting board
    cyl(65, 91, -130, 12, 15, C.steel, SHINY), cyl(65, 106, -130, 12.5, 1, C.steel, SHINY), sph(65, 108, -130, 2, C.dark), // stock pot,
    box(51, 101, -132, 53, 103, -128, C.dark), box(77, 101, -132, 79, 103, -128, C.dark),   // lid and handles

    // the table: 1.8 m x 90 cm, 75 cm high
    box(-90, 71, 5, 90, 75, 95, C.wood), ...[[-86, 9], [80, 9], [-86, 85], [80, 85]].map(([x, z]) => box(x, 0, z, x + 6, 71, z + 6, C.wood)),
    // on it: a mug of coffee (hollow: fall in and it's a hot bath, back to the counter, match.js), sugar cubes, two
    // books, a plate with a cookie, a coin
    cup(MUG.c[0], MUG.c[1], MUG.c[2], MUG.r, MUG.h, MUG.t, MUG.f, C.blue, { spec: 0.6 }), ...chain([[34, 78, 45], [37.6, 78.6, 45], [37.6, 82, 45], [34, 82.6, 45]], 0.7, C.blue, { spec: 0.6 }),
    box(40, 75, 52, 41.6, 76.6, 53.6, C.white), box(42.2, 75, 51.2, 43.8, 76.6, 52.8, C.white), box(40.8, 76.6, 52.3, 42.4, 78.2, 53.9, C.white),
    box(-55, 75, 30, -31, 78, 47, C.blue), box(-52, 78, 32, -34, 80.5, 46, C.red),
    cyl(0, 75, 65, 13, 1.2, C.white, { spec: 0.5 }), cyl(3, 76.2, 62, 3.5, 0.8, C.cookie),
    cyl(-12, 75, 40, 1.15, 0.25, C.brass, SHINY),
    // a trolley beside the counter, its top at worktop height, 18 cm out from the worktop's edge: a gap to hop (and
    // bridge) across. A red top and a lower shelf on steel legs, castors, and a push handle on the end
    box(15, 88, -74, 55, 91, -44, C.red), box(15, 28, -74, 55, 30, -44, C.red),
    // (the legs stand 3 mm in from the edges: flush with them, their faces and the shelf's fought over the same plane
    // where they pass through it, and flickered)
    ...[[15.3, -73.7], [53.2, -73.7], [15.3, -45.8], [53.2, -45.8]].map(([x, z]) => box(x, 4, z, x + 1.5, 88.5, z + 1.5, C.steel, STEEL)), // (and up into the top)
    ...[[16, -73], [54, -73], [16, -45], [54, -45]].map(([x, z]) => cyl(x, 0, z, 2.2, 4, C.dark)),
    ...chain([[55, 89, -70], [59, 93, -70], [59, 93, -48], [55, 89, -48]], 0.8, C.steel, STEEL),
    // a chair, pushed in under the window
    ...chair(2.5, 148, -1),
    // another, scooted back from the table toward the trolley: a stepping stone, trolley to the top of its back to the
    // table, a leap each (32 cm out and 13 down, then 13 cm). Where it stands and how tall it is (78 cm) are
    // measured, for a tap of leap (full power) with the view as it rests: within a centimetre of the
    // trolley's edge it lands on top of the back, from further behind (to 10 cm) on its side, a step below the top, and
    // from there 40% or more gets to the table. The gym's web bridge (env.js) passes a little under 2 cm over it
    ...chair(35, -10, 1),

    // a ceiling fan over the table with its lamp underneath. These are the parts that stay still: the canopy on the
    // ceiling, the downrod, the switch cup under the motor, the lamp's stem, shade and bulb (fan.js lights those two,
    // and turns the motor and blades, see fan below)
    cyl(0, 236, 50, 7, 4, C.white), cyl(0, 196, 50, 0.9, 40, C.dark),
    cyl(0, 180, 50, 5, 6, C.brass, STEEL), cyl(0, 175, 50, 0.6, 5, C.dark),
    cyl(0, 160, 50, 18, 15, C.yellow, { lamp: 'shade' }), sph(0, 158, 50, 5, C.cream, { lamp: 'bulb' }),
    // the wall switch for it, beside the window: a double plate, light on the left, fan on the right (fan.js has the levers)
    box(58, 118, Z - 0.6, 69.5, 129.5, Z, C.white, { spec: 0.5 }),
    // a heating pipe up the left wall, on brackets
    cyl(-205.5, 0, 56, 1.5, H, C.steel, STEEL), ...[60, 140, 200].map(y => box(-X, y, 54.5, -205.5, y + 2, 57.5, C.steel, STEEL)),
    // shelves on the walls to leap between: a radio with an aerial, a pot plant, a row of books
    box(185, 65, -15, X, 67.5, 45, C.wood), box(190, 67.5, -5, 204, 80, 22, C.dark), cap([200, 80, 18], [196, 104, 10], 0.4, C.steel, STEEL),
    box(185, 120, 45, X, 122.5, 105, C.wood), cyl(197, 122.5, 75, 6, 11, C.clay), sph(197, 139, 75, 9, C.leaf), sph(192, 146, 80, 6, C.leaf),
    // the window over the chair: sky-blue glass set a centimetre back in a frame with a cross of glazing bars (all of it
    // climbable; flies love it, see lures), and a deep sill with a cactus on it
    box(-60, 110, Z - 1, 40, 190, Z, C.sky, { e: 0.7, spec: 0.9 }),
    box(-63, 107, Z - 2, -60, 193, Z, C.white), box(40, 107, Z - 2, 43, 193, Z, C.white),
    box(-63, 190, Z - 2, 43, 193, Z, C.white), box(-63, 107, Z - 2, 43, 110, Z, C.white),
    box(-11.5, 110, Z - 1.5, -8.5, 190, Z, C.white), box(-60, 148.5, Z - 1.5, 40, 151.5, Z, C.white),
    box(-68, 103, Z - 12, 48, 107, Z, C.white, { spec: 0.4 }), box(-62, 97, Z - 3, 42, 103, Z, C.white), // sill, and the apron under it
    cyl(28, 107, Z - 7, 4, 6, C.clay), cap([28, 113, Z - 7], [28, 124, Z - 7], 2.4, C.leaf),
    ...chain([[28, 117, Z - 7], [32.5, 117, Z - 7], [32.5, 121.5, Z - 7]], 1.2, C.leaf),
    box(-X, 105, -30, -185, 107.5, 30, C.wood),
    box(-207, 107.5, -20, -189, 130, -17, C.blue), box(-207, 107.5, -16.5, -190, 127, -13.5, C.red), box(-207, 107.5, -13, -188, 132, -9.5, C.green),
  ];

  // drawn, not solid: seams, slots, labels. Each sits D (a quarter of a
  // centimetre) proud of what it is on, and a label on a label another D, so the depth buffer can tell them apart
  // from across the room
  const D = 0.25;
  const decor = [
    ...[-30, 30].map(x => box(x - 0.3, 12, -95, x + 0.3, 85, -95 + D, C.dark)), box(-X, 71.7, -95, -150, 72.3, -95 + D, C.dark), box(-90, 71.7, -95, 100, 72.3, -95 + D, C.dark), // door and drawer seams
    box(-142, 16, -93, -98, 66, -93 + D, C.dark, { spec: 0.9 }), box(-150, 71.7, -93, -90, 72.3, -93 + D, C.dark), // the oven's window, and its door's top
    ...[-142, -134, -106, -98].map(x => box(x - 1.5, 80.5, -93, x + 1.5, 83.5, -93 + D, C.dark)), // the oven's dials (pretend ones)
    box(-127.5, 94, -149, -125.5, 97, -149 + D, C.orange, { e: 0.4 }), box(-127, 94.2, -149, -126, 95.6, -149 + 2 * D, C.yellow, { e: 0.6 }), // the switch's label: a flame
    box(-126.3, 147, -120, -125.7, 213, -120 + D, C.dark),
    box(120, 124.7, -90, 190, 125.3, -90 + D, C.dark), box(140, 72, -90, 161, 102, -90 + D, C.paper, { e: 0.2 }), // freezer seam, the drawing
    box(146, 80, -90, 151, 85, -90 + 2 * D, C.orange), box(152, 88, -90, 157, 94, -90 + 2 * D, C.leaf), // ...of a sun and a tree, more or less
    box(-181, 110, -135, -163, 110 + D, -133.5, C.dark), box(-181, 110, -128.5, -163, 110 + D, -127, C.dark), // toaster slots
    box(-32, 96, -143, -19, 116, -143 + D, C.orange), box(-29, 99, -143, -22, 106, -143 + 2 * D, C.white),  // cereal box front
    cyl(MUG.c[0], MUG.c[1] + MUG.f, MUG.c[2], MUG.ri - 0.03, MUG.coffee - MUG.c[1] - MUG.f, C.coffee, { spec: 0.9 }), // the coffee, filling the mug
    box(60.7, 127.2, Z - 0.6 - D, 61.7, 128.2, Z - 0.6, C.yellow, { e: 0.6 }),             // the switch's labels: a little sun
    box(65.3, 127.6, Z - 0.6 - D, 67.3, 127.8, Z - 0.6, C.blue), box(66.2, 126.7, Z - 0.6 - D, 66.4, 128.7, Z - 0.6, C.blue), // and a fan
  ];

  // flies are drawn to the window, as real ones are: they land on its sill (not the glass: a spider on the glass, in
  // its frame, hardly ever caught one there) and buzz about in front of it
  // ...and to the lamp, while it is on (lamp: fan.js says when), twice as much as to the window: they land on the
  // shade and the bulb, and circle under it
  const lures = [
    { land: { min: [-66, 106, Z - 12], max: [46, 109, Z - 3] }, air: { min: [-55, 112, Z - 40], max: [35, 160, Z - 15] } },
    { lamp: true, weight: 2, land: { min: [-19, 154, 31], max: [19, 176, 69] }, air: { min: [-28, 118, 22], max: [28, 146, 78] } },
    // ...and to food: the fruit in the bowl, the cookie on its plate, the sugar cubes and the mug's rim (never into the
    // coffee: match.js keeps them out of it)
    { food: true, land: { min: [-84, 96, -136], max: [-56, 106, -108] }, air: { min: [-90, 113, -135], max: [-50, 140, -100] } },
    { food: true, weight: 0.6, land: { min: [-11, 75.5, 51], max: [15, 78, 79] }, air: { min: [-20, 92, 30], max: [50, 115, 80] } },
    { food: true, weight: 0.6, land: { min: [25, 75, 40], max: [44, 86, 55] }, air: { min: [-20, 92, 30], max: [50, 115, 80] } },
    // ...and to the hob's rings, warm or not (all but the one under the kettle). Lit, a ring crisps a fly that comes
    // down on it, or buzzes in the hot air over it (cooker.js)
    ...[[-135, -107, 8], [-105, -107, 6], [-135, -136, 6]].map(([x, z, r]) => ({ hob: true, weight: 0.4,
      land: { min: [x - 0.8 * r, 90.5, z - 0.8 * r], max: [x + 0.8 * r, 92, z + 0.8 * r] }, air: { min: [-145, 104, -137], max: [-95, 125, -100] } })),
  ];

  // the fan: hub = the middle of the blades, which turn about the vertical through it. A real 1.3 m ceiling fan:
  // five blades out to 62 cm, on a motor 20 cm across. Its switch: a lever each, centred at (x, y), standing out from z
  const fan = {
    hub: [0, 191, 50], motor: { r: 10, y: 186, h: 10 }, blades: 5, root: 11, reach: 62, width: 12, thick: 0.8,
    plate: { min: [58, 118, Z - 3], max: [69.5, 129.5, Z] }, levers: { light: [61.2, 123.75], fan: [66.3, 123.75] }, face: Z - 0.6,
  };

  // the cooker's switch, on the face of the hob's back panel (z = face): the lever's middle (x, y), and the little light
  // beside it that is red while the rings are on. hob: the height of the hob's glass (the rings sit on it)
  const cooker = { lever: [-120, 95], lamp: [-114, 95], face: -149, hob: 91 };

  // the light: the sun shines in through the window (the only way in: walls and ceiling stop it) and lands on the
  // table, and the lamp's bulb hangs under its shade over the table (fan.js switches it). window: the glass's opening
  const sun = YS.math.norm([0.25, -0.75, -1]), window = { min: [-60, 110, Z - 1], max: [40, 190, Z] }, bulb = [0, 154, 50];
  YS.KITCHEN = { solids, decor, lures, fan, cooker, mug: MUG, start: [-5, 91.3, -100], sun, window, bulb };
})(globalThis.YS = globalThis.YS || {});
