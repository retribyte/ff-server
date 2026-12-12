// Galaxy map request checks (src/galaxy/galaxy.validation.ts): no database.
import { test } from "node:test";
import assert from "node:assert/strict";
import { GalaxyInputError, ID_MAX, canOrbit, checkBeltWidth, componentCount, isId, checkClearance, checkNotDesignation, checkOneOfGroupZone, checkGroupZone, checkPlacement, innerLimitKm, designationLike, parseBody, parseBodyTree, parsePlace, placeSlugFor, slugFor } from "../src/galaxy/galaxy.validation.js";

const planet = { kind: "PLANET", name: "Barbona", type: "ocean", radiusKm: 7800, orbit: 0.62 };

test("a landmark needs a name and defaults its category", () => {
    assert.throws(() => parsePlace({ kind: "LANDMARK", x: 1, y: 2 }), /needs a name/);
    assert.deepEqual(parsePlace({ kind: "LANDMARK", name: " M13 ", x: 1, y: 2 }), {
        kind: "LANDMARK", name: "M13", x: 1, y: 2, z: 0, region: null, category: "landmark", description: null,
    });
    assert.throws(() => parsePlace({ kind: "LANDMARK", name: "M13", x: 1, y: 2, category: "pub" }), /category must be one of/);
});

test("a system may be unnamed, and has no category", () => {
    const place = parsePlace({ kind: "SYSTEM", name: "", x: 10, y: -5, z: 0.1, region: "GU" });
    assert.equal(place.name, null);
    assert.equal(place.region, "GU");
    assert.equal(place.category, null);
    assert.throws(() => parsePlace({ kind: "SYSTEM", x: 1, y: 1, category: "station" }), /Only a landmark/);
});

test("positions must be numbers inside the galaxy", () => {
    for (const bad of [{ x: 60, y: 0 }, { x: 30, y: 30, z: 30 }, { x: "1", y: 2 }, { x: 1 }, { x: NaN, y: 1 }]) {
        assert.throws(() => parsePlace({ kind: "LANDMARK", name: "X", ...bad }), GalaxyInputError, JSON.stringify(bad));
    }
});

test("an edit checks only what is sent and cannot change the kind", () => {
    assert.deepEqual(parsePlace({ description: "Hi" }, true, "SYSTEM"), { description: "Hi" });
    // A position sent on its own is placed by hand: it is no longer "somewhere in" a region
    assert.deepEqual(parsePlace({ x: 3, y: 4 }, true, "SYSTEM"), { x: 3, y: 4, z: 0, region: null });
    assert.deepEqual(parsePlace({ x: 3, y: 4, region: "GU" }, true, "SYSTEM"), { x: 3, y: 4, z: 0, region: "GU" });
    assert.deepEqual(parsePlace({ name: null }, true, "SYSTEM"), { name: null });
    assert.throws(() => parsePlace({ name: null }, true, "LANDMARK"), /needs a name/);
    assert.throws(() => parsePlace({ kind: "LANDMARK" }, true, "SYSTEM"), /cannot change its kind/);
    assert.throws(() => parsePlace({ y: 4 }, true, "SYSTEM"), /x must be a number/);
    assert.throws(() => parseBody({ parentId: 3 }, true, "PLANET"), /another parent/);
});

test("descriptions are sanitized", () => {
    assert.equal(parsePlace({ description: "<script>x</script>A <b>wet</b> place" }, true, "SYSTEM").description, "A <b>wet</b> place");
});

test("slugs are checked, and come from the name when not sent", () => {
    assert.throws(() => parsePlace({ slug: "Not A Slug" }, true, "SYSTEM"), /slug must be/);
    assert.equal(slugFor("Zarazoga-9", undefined), "zarazoga_9");
    assert.equal(slugFor("Earth", "terra"), "terra");
    assert.equal(slugFor(null, null), null);
    assert.equal(slugFor("???", null), null);
});

test("bodies are held to their kind's rules", () => {
    assert.deepEqual(parseBody(planet), { ...planet, massSun: null, width: null, ordinal: null, builtYear: null, iteration: null, color: null, description: null });
    assert.deepEqual(parseBody({ kind: "STAR", type: "sunlike" }), { kind: "STAR", name: null, type: "sunlike", radiusKm: null, massSun: null, orbit: null, width: null, ordinal: null, builtYear: null, iteration: null, color: null, description: null });
    // A star may weigh other than its type's usual (a tiny black hole); nothing else carries a massSun
    assert.equal(parseBody({ kind: "STAR", type: "black_hole", massSun: 1e-6 }).massSun, 1e-6);
    assert.deepEqual(parseBody({ massSun: null }, true, "STAR"), { massSun: null });
    assert.throws(() => parseBody({ ...planet, massSun: 1 }), /Only a star has a massSun/);
    assert.throws(() => parseBody({ kind: "STAR", type: "sunlike", massSun: 0 }), /massSun must be above 0/);
    assert.equal(parseBody({ kind: "STATION", name: "Dock", orbit: 9000 }).type, "artificial");
    // A planet or moon may go by its designation alone; a station may not
    assert.equal(parseBody({ ...planet, name: "" }).name, null);
    assert.equal(parseBody({ kind: "MOON", type: "rocky", radiusKm: 1737, orbit: 384400 }).name, null);
    assert.throws(() => parseBody({ kind: "STATION", orbit: 9000 }), /station needs a name/);
    // A belt has a width in place of a size, may go unnamed, and is rocky unless it says otherwise
    const belt = parseBody({ kind: "BELT", orbit: 2.7, width: 1 });
    assert.deepEqual([belt.name, belt.type, belt.radiusKm, belt.width], [null, "rocky", null, 1]);
    assert.throws(() => parseBody({ kind: "BELT", orbit: 2.7 }), /width must be a number/);
    assert.throws(() => parseBody({ kind: "BELT", orbit: 2.7, width: 6 }), /less than twice its orbit/);
    assert.throws(() => parseBody({ kind: "BELT", orbit: 2.7, width: 1, radiusKm: 5 }), /not a radiusKm/);
    assert.throws(() => parseBody({ kind: "MOON", type: "rocky", radiusKm: 1737, orbit: 384400, width: 5 }), /Only a belt/);
    assert.equal(parseBody({ ...planet, ordinal: 3 }).ordinal, 3);
    assert.equal(parseBody({ ordinal: null }, true, "PLANET").ordinal, null);
    for (const bad of [0, 1.5, 100, "3"]) assert.throws(() => parseBody({ ...planet, ordinal: bad }), /ordinal must be/, String(bad));
    assert.throws(() => parseBody({ kind: "MOON", name: "Luna", type: "rocky", radiusKm: 1737, orbit: 384400, ordinal: 1 }), /Only a planet \(or a group of planets\)/);
    for (const type of ["gaia", "forest", "hell"]) assert.equal(parseBody({ ...planet, type }).type, type);
    assert.throws(() => parseBody({ ...planet, type: "sunlike" }), /type must be one of/);
    assert.throws(() => parseBody({ kind: "STAR", type: "ocean" }), /type must be one of/);
    // A star's orbit is checked against its place in the tree (checkPlacement): a companion has one, the primary none
    assert.equal(parseBody({ kind: "STAR", type: "sunlike", orbit: 40 }).orbit, 40);
    assert.equal(parseBody({ kind: "STAR", type: "sunlike" }).orbit, null);
    assert.throws(() => parseBody({ ...planet, radiusKm: undefined }), /needs a radiusKm/);
    assert.throws(() => parseBody({ ...planet, orbit: 0 }), /orbit must be above 0/);
    assert.throws(() => parseBody({ ...planet, color: "red" }), /#rrggbb/);
    assert.equal(parseBody({ color: "#AABBCC" }, true, "PLANET").color, "#aabbcc");
});

test("a system's bodies are one primary with what may orbit under it", () => {
    const moon = { kind: "MOON", name: "Luna", type: "rocky", radiusKm: 1737, orbit: 384400 };
    const station = { kind: "STATION", name: "Dock", orbit: 9000 };
    const tree = parseBodyTree([{ kind: "STAR", type: "sunlike", children: [{ ...planet, children: [{ ...moon, children: [station] }] }, station] }]);
    assert.equal(tree.children.length, 2);
    assert.equal(tree.children[0].children[0].children[0].kind, "STATION");
    assert.throws(() => parseBodyTree(undefined), /needs its star/);
    assert.throws(() => parseBodyTree([]), /needs its star/);
    assert.throws(() => parseBodyTree([planet]), /primary is a star or a group of stars, not a planet/);
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike" }, { kind: "STAR", type: "white" }]), /needs its star/);
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike", children: [moon] }]), /moon orbits a planet/);
    // A belt circles the star, a planet or a moon (where it is a ring)
    const ring = { kind: "BELT", type: "ice", orbit: 100000, width: 60000 };
    const belted = parseBodyTree([{ kind: "STAR", type: "sunlike", children: [{ kind: "BELT", orbit: 2.7, width: 1 }, { ...planet, children: [ring, { ...moon, children: [ring] }] }] }]);
    assert.deepEqual([belted.children[0].kind, belted.children[1].children[0].kind, belted.children[1].children[1].children[0].kind], ["BELT", "BELT", "BELT"]);
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike", children: [{ kind: "STAR", type: "white" }] }]), /needs an orbit/);
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike", orbit: 3 }]), /primary has no orbit/);
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike", children: [{ ...planet, children: [planet] }] }]), /planet orbits a star/);
    const many = Array.from({ length: 1000 }, (_, i) => ({ ...planet, name: `P${i}` }));
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike", children: many }]), /at most 1000/);
});

test("introOf keeps what stands before the first heading", async () => {
    const { introOf } = await import("../src/wiki/wiki.client.js");
    assert.equal(introOf("Barbona is an oceanic planet.\n\n\n== Weather ==\nStorms."), "Barbona is an oceanic planet.");
    assert.equal(introOf("One sentence. A second that is cut off by the lim..."), "One sentence.");
    assert.equal(introOf("\n\n== History ==\nOnly sections."), null);
    assert.equal(introOf(""), null);
});

test("a station's build year and iteration are its own, entered by hand", () => {
    const dock = { kind: "STATION", name: "Dock", orbit: 9000 };
    assert.deepEqual([parseBody(dock).builtYear, parseBody(dock).iteration], [null, null]);
    const built = parseBody({ ...dock, builtYear: 3016, iteration: 2 });
    assert.deepEqual([built.builtYear, built.iteration], [3016, 2]);
    // Before the Galactic Union's founding, even millions of years
    assert.equal(parseBody({ ...dock, builtYear: -2_000_000 }).builtYear, -2_000_000);
    assert.throws(() => parseBody({ ...dock, builtYear: 3016.5 }), /whole GUY year/);
    assert.throws(() => parseBody({ ...dock, iteration: 0 }), /iteration must be/);
    assert.throws(() => parseBody({ ...dock, iteration: 100 }), /iteration must be/);
    assert.throws(() => parseBody({ ...planet, builtYear: 3016 }), /Only a station has a builtYear/);
    assert.throws(() => parseBody({ ...planet, iteration: 1 }), /Only a station has an iteration/);
    assert.deepEqual(parseBody({ builtYear: null }, true, "STATION"), { builtYear: null });
});

test("a star or system is never named with one character", () => {
    assert.throws(() => parseBody({ kind: "STAR", name: "V", type: "sunlike" }), /at least two characters/);
    assert.throws(() => parsePlace({ kind: "SYSTEM", name: "V", x: 1, y: 1 }), /at least two characters/);
    assert.throws(() => parsePlace({ name: "V" }, true, "SYSTEM"), /at least two characters/);
    assert.equal(parseBody({ kind: "STAR", name: "Vo", type: "sunlike" }).name, "Vo");
    // Anything else may be
    assert.equal(parseBody({ ...planet, name: "X" }).name, "X");
    assert.equal(parsePlace({ kind: "LANDMARK", name: "X", x: 1, y: 1 }).name, "X");
});

test("nothing is named like its system's designations", () => {
    for (const name of ["Sol-3", "Sol-3a", "sol-12", "Sol-V", "Sol-IX.1", "Sol-6-I", "Sol-5.L4", "Sol.3016-02", "Sol-V(17)"]) assert.ok(designationLike(name, "Sol"), name);
    for (const name of ["Sol-Runner", "Sol-Mart", "Solaris-3", "Sol Station", "Earth", "Eflah II"]) assert.ok(!designationLike(name, "Sol"), name);
    assert.ok(!designationLike("Sol-3", null));
    assert.throws(() => checkNotDesignation("Eyacara-6", "Eyacara", "PLANET"), /Leave the name empty.*ordinal/);
    assert.throws(() => checkNotDesignation("Sol.3016-02", "Sol", "STATION"), /builtYear and iteration/);
    assert.doesNotThrow(() => checkNotDesignation("Ophiuchus-D", "Ophiuchus-D", "STAR"));
    const tree = (name: string) => [{ kind: "STAR", name: "Eyacara", type: "white", children: [{ ...planet, name }] }];
    assert.throws(() => parseBodyTree(tree("Eyacara-6")), /written like a designation/);
    assert.equal(parseBodyTree(tree("Barbona")).children[0].name, "Barbona");
});

test("a star may have companion stars, and a group of stars or planets orbits its barycenter", () => {
    const moon = { kind: "MOON", type: "rocky", radiusKm: 1737, orbit: 384400 };
    // A companion orbits the primary with planets of its own
    const companion = parseBodyTree([{ kind: "STAR", name: "Gemella", type: "sunlike", children: [planet, { kind: "STAR", type: "red_dwarf", orbit: 40, children: [planet] }] }]);
    assert.equal(companion.children[1].children[0].kind, "PLANET");
    // A group of stars as the primary, a planet round both, and a group of planets in a planet's slot with a moon round both
    const group = { kind: "BARYCENTER", type: "planets", orbit: 3, ordinal: 4, children: [{ ...planet, orbit: 9000 }, { ...planet, name: "Other", orbit: 11000 }, moon] };
    const tree = parseBodyTree([{ kind: "BARYCENTER", type: "stars", children: [{ kind: "STAR", type: "sunlike", orbit: 0.1 }, { kind: "STAR", type: "orange", orbit: 0.12 }, planet, group] }]);
    assert.deepEqual(tree.children.map((c) => c.kind), ["STAR", "STAR", "PLANET", "BARYCENTER"]);
    assert.equal(tree.children[3].ordinal, 4);
    // A hierarchical triple: a group inside a group
    parseBodyTree([{ kind: "BARYCENTER", type: "stars", children: [{ kind: "STAR", type: "sunlike", orbit: 1 }, { kind: "BARYCENTER", type: "stars", orbit: 1.5, children: [{ kind: "STAR", type: "red_dwarf", orbit: 0.01 }, { kind: "STAR", type: "red_dwarf", orbit: 0.012 }] }] }]);

    assert.ok(canOrbit({ kind: "MOON", type: "rocky" }, { kind: "BARYCENTER", type: "planets" }));
    assert.ok(!canOrbit({ kind: "MOON", type: "rocky" }, { kind: "BARYCENTER", type: "stars" }));
    assert.ok(!canOrbit({ kind: "STAR", type: "sunlike" }, { kind: "BARYCENTER", type: "planets" }));
    assert.ok(!canOrbit({ kind: "BARYCENTER", type: "planets" }, null));
    assert.throws(() => parseBodyTree([{ kind: "BARYCENTER", type: "planets", orbit: 3, children: [planet] }]), /primary is a star or a group of stars, not a group of planets/);
    assert.throws(() => parseBodyTree([{ kind: "STAR", type: "sunlike", children: [{ ...planet, children: [{ kind: "BARYCENTER", type: "planets", orbit: 9000 }] }] }]), /group of planets orbits a star or a group of stars/);
    // One of a group of planets leaves the planet number to the group
    assert.throws(() => checkPlacement({ kind: "PLANET", type: "rocky", orbit: 9000, ordinal: 2 }, { kind: "BARYCENTER", type: "planets" }), /group takes the planet number/);
    // A barycenter is a point of one of two types, and a planet group alone takes an ordinal
    assert.throws(() => parseBody({ kind: "BARYCENTER", type: "moons" }), /type must be one of: stars, planets/);
    assert.throws(() => parseBody({ kind: "BARYCENTER", type: "stars", radiusKm: 5 }), /no radiusKm/);
    assert.throws(() => parseBody({ kind: "BARYCENTER", type: "stars", ordinal: 2 }), /Only a planet/);
    assert.throws(() => parseBody({ kind: "BARYCENTER", type: "planets" }), /orbit must be a number/);
    assert.throws(() => parseBody({ type: "planets" }, true, "BARYCENTER", "stars"), /cannot change between stars and planets/);
    assert.equal(parseBody({ ordinal: 5 }, true, "BARYCENTER", "planets").ordinal, 5);
});

test("a companion star named like a designation is refused too", () => {
    assert.ok(designationLike("Gemella-B", "Gemella"));
    assert.ok(designationLike("Gemella-AB", "Gemella"));
    assert.ok(!designationLike("Gemella Test B", "Gemella Test"));
    assert.throws(() => parseBodyTree([{ kind: "STAR", name: "Gemella", type: "sunlike", children: [{ kind: "STAR", name: "Gemella-B", type: "red_dwarf", orbit: 40 }] }]), /star goes by its designation/);
});

test("a moon stays outside its planet's Roche limit, a station outside the planet", () => {
    const earth = { kind: "PLANET" as const, type: "rocky", radiusKm: 6371 };
    // Rock round rock: 1.26 R. Ice is lighter, so it must keep farther off: 1.26 R (1 / 0.35)^(1/3)
    assert.equal(Math.round(innerLimitKm({ kind: "MOON", type: "rocky" }, earth)!), 8027);
    assert.equal(Math.round(innerLimitKm({ kind: "MOON", type: "ice" }, earth)!), 11391);
    assert.equal(Math.round(innerLimitKm({ kind: "STATION", type: "artificial" }, earth)!), 6562);
    // No limit round a group of planets (no radius), a moon, or a star; nor for a ring
    assert.equal(innerLimitKm({ kind: "MOON", type: "rocky" }, { kind: "BARYCENTER", type: "planets", radiusKm: null }), null);
    assert.equal(innerLimitKm({ kind: "STATION", type: "artificial" }, { kind: "MOON", type: "rocky", radiusKm: 1737 }), null);
    assert.equal(innerLimitKm({ kind: "BELT", type: "ice" }, earth), null);

    assert.throws(() => checkClearance({ kind: "MOON", type: "rocky", orbit: 8000 }, earth), /Roche limit: at least 8,028 km out/);
    assert.doesNotThrow(() => checkClearance({ kind: "MOON", type: "rocky", orbit: 8028 }, earth));
    assert.throws(() => checkClearance({ kind: "STATION", type: "artificial", orbit: 6400 }, earth), /inside its planet: at least 6,563 km out/);
    assert.doesNotThrow(() => checkClearance({ kind: "STATION", type: "artificial", orbit: 7000 }, earth));
    // The same rule when a system is sent whole
    const star = (children: unknown[]) => [{ kind: "STAR", type: "sunlike", children: [{ ...planet, children }] }];
    assert.throws(() => parseBodyTree(star([{ kind: "MOON", type: "ice", radiusKm: 500, orbit: 9000 }])), /Roche limit/);
    assert.throws(() => parseBodyTree(star([{ kind: "STATION", name: "Dock", orbit: 7000 }])), /inside its planet/);
    assert.doesNotThrow(() => parseBodyTree(star([{ kind: "MOON", type: "rocky", radiusKm: 500, orbit: 20000 }])));
});

test("a whole system takes the system's name as its stem when the primary has none", () => {
    const tree = (name: string | null) => [{ kind: "STAR", name, type: "orange", children: [{ kind: "PLANET", name: "Testo-3", type: "rocky", radiusKm: 6000, orbit: 1 }] }];
    assert.throws(() => parseBodyTree(tree(null), "Testo"), /written like a designation/);
    assert.throws(() => parseBodyTree(tree("Testo"), null), /written like a designation/);
    assert.doesNotThrow(() => parseBodyTree(tree(null), null));
});

test("a group in a new system arrives with its two components", () => {
    const star = (type: string) => ({ kind: "STAR", name: null, type, orbit: 1 });
    const group = (children: unknown[]) => [{ kind: "BARYCENTER", type: "stars", children }];
    assert.doesNotThrow(() => parseBodyTree(group([star("orange"), star("red_dwarf")])));
    assert.throws(() => parseBodyTree(group([star("orange")])), /needs at least two stars/);
    assert.throws(() => parseBodyTree(group([])), /needs at least two stars/);
    assert.equal(componentCount("planets", [{ kind: "PLANET", type: "rocky" }, { kind: "MOON", type: "rocky" }]), 1);
});

test("a belt's width stays under twice its orbit", () => {
    assert.doesNotThrow(() => checkBeltWidth(0.2, 0.12));
    assert.throws(() => checkBeltWidth(1, 0.12), /less than twice its orbit/);
    assert.doesNotThrow(() => checkBeltWidth(null, 0.12));
});

test("ids are whole numbers an int4 column can hold", () => {
    assert.ok(isId(1) && isId(ID_MAX));
    for (const bad of [0, -1, 1.5, ID_MAX + 1, 1e12, "3", null]) assert.equal(isId(bad), false, String(bad));
});

test("checkGroupZone keeps a group inside what circles it, and that outside the group", () => {
    const a = { id: 1, kind: "STAR" as const, type: "black_hole", orbit: 0.01 };
    const b = { id: 2, kind: "STAR" as const, type: "blue_giant", orbit: 0.2 };
    const planet = { id: 3, kind: "PLANET" as const, type: "gas", orbit: 4.39 };
    assert.doesNotThrow(() => checkGroupZone("stars", [a, b, planet], 2));
    // A star moved out past the planet (KD81)
    const far = { ...b, orbit: 23.4 };
    assert.throws(() => checkGroupZone("stars", [a, far, planet], 2), { message: "A star in a group must orbit closer than the group's first planet." });
    // A planet moved in among the stars
    assert.throws(() => checkGroupZone("stars", [a, b, { ...planet, orbit: 0.1 }], 3), { message: "A planet must orbit further than its stars." });
    // A belt counts from its band's inner edge; a station by its orbit
    assert.throws(() => checkGroupZone("stars", [a, b, { id: 4, kind: "BELT", type: "rocky", orbit: 0.5, width: 0.7 }], 4), { message: "A belt must orbit further than its stars." });
    assert.throws(() => checkGroupZone("stars", [a, far, { id: 5, kind: "STATION", type: "artificial", orbit: 3 }, planet], 2), { message: "A star in a group must orbit closer than the group's first station." });
    // An inner group reaches its orbit plus its own farther star's
    const inner = { id: 6, kind: "BARYCENTER" as const, type: "stars", orbit: 3, children: [{ id: 7, kind: "STAR" as const, type: "orange", orbit: 1.5 }, { id: 8, kind: "STAR" as const, type: "orange", orbit: 1 }] };
    assert.throws(() => checkGroupZone("stars", [a, inner, planet], 6), { message: "A star in a group must orbit closer than the group's first planet." });
    // Round a group of planets: moons and rings
    const p1 = { id: 9, kind: "PLANET" as const, type: "rocky", orbit: 20000 };
    const p2 = { id: 10, kind: "PLANET" as const, type: "rocky", orbit: 30000 };
    assert.throws(() => checkGroupZone("planets", [p1, p2, { id: 11, kind: "MOON", type: "ice", orbit: 25000 }], 11), { message: "A moon must orbit further than its planets." });
    assert.throws(() => checkGroupZone("planets", [p1, p2, { id: 12, kind: "BELT", type: "ice", orbit: 40000, width: 30000 }], 12), { message: "A ring must orbit further than its planets." });
    assert.throws(() => checkGroupZone("planets", [p1, { ...p2, orbit: 90000 }, { id: 11, kind: "MOON", type: "ice", orbit: 50000 }], 10), { message: "A planet in a group must orbit closer than the group's first moon." });
});

test("checkOneOfGroupZone keeps what circles one of a group within a third of the group's distance", () => {
    const planet = { id: 3, kind: "PLANET" as const, type: "rocky", orbit: 2 };
    const a = { id: 1, kind: "STAR" as const, type: "blue_giant", orbit: 1, children: [planet] };
    const b = { id: 2, kind: "STAR" as const, type: "white", orbit: 8 };
    assert.doesNotThrow(() => checkOneOfGroupZone("stars", [a, b], 3));
    // Rothvar: 71.7 AU round one star of a group 9 AU apart
    assert.throws(() => checkOneOfGroupZone("stars", [{ ...a, children: [{ ...planet, orbit: 71.7 }] }, b], 3), { message: "A planet circling one star of a group must orbit within a third of the distance between the group's stars." });
    // The stars moved closer than three times the planet's orbit
    assert.throws(() => checkOneOfGroupZone("stars", [a, { ...b, orbit: 4 }], 2), { message: "Stars in a group must be at least three times as far apart as anything circling only one of them." });
    // A belt counts to its band's outer edge
    assert.throws(() => checkOneOfGroupZone("stars", [{ ...a, children: [{ id: 4, kind: "BELT" as const, type: "rocky", orbit: 2.5, width: 1.2 }] }, b], 4), { message: "A belt circling one star of a group must orbit within a third of the distance between the group's stars." });
    // Round an inner group, what circles both of its stars counts; its own stars don't
    const inner = { id: 5, kind: "BARYCENTER" as const, type: "stars", orbit: 1, children: [{ id: 6, kind: "STAR" as const, type: "orange", orbit: 0.1 }, { id: 7, kind: "STAR" as const, type: "orange", orbit: 0.1 }, { ...planet, orbit: 4 }] };
    assert.throws(() => checkOneOfGroupZone("stars", [inner, b], 3), { message: "A planet circling one star of a group must orbit within a third of the distance between the group's stars." });
    assert.doesNotThrow(() => checkOneOfGroupZone("stars", [{ ...inner, children: inner.children.slice(0, 2) }, b]));
    // Round one planet of a group: moons and rings, in km
    const moon = { id: 13, kind: "MOON" as const, type: "rocky", orbit: 20000 };
    const p1 = { id: 11, kind: "PLANET" as const, type: "rocky", orbit: 30000, children: [moon] };
    const p2 = { id: 12, kind: "PLANET" as const, type: "rocky", orbit: 60000 };
    assert.doesNotThrow(() => checkOneOfGroupZone("planets", [p1, p2], 13));
    assert.throws(() => checkOneOfGroupZone("planets", [{ ...p1, children: [{ ...moon, orbit: 40000 }] }, p2], 13), { message: "A moon circling one planet of a group must orbit within a third of the distance between the group's planets." });
    assert.throws(() => checkOneOfGroupZone("planets", [p1, { ...p2, orbit: 20000 }], 12), { message: "Planets in a group must be at least three times as far apart as anything circling only one of them." });
    assert.throws(() => checkOneOfGroupZone("planets", [{ ...p1, children: [{ id: 14, kind: "BELT" as const, type: "ice", orbit: 25000, width: 12000 }] }, p2], 14), { message: "A ring circling one planet of a group must orbit within a third of the distance between the group's planets." });
});

test("parseBodyTree refuses a new system whose planet circles one star too far out", () => {
    const tree = (planetOrbit: number) => [{ kind: "BARYCENTER", type: "stars", children: [
        { kind: "STAR", type: "orange", name: "Aa", orbit: 1, children: [{ kind: "PLANET", type: "rocky", radiusKm: 6000, orbit: planetOrbit }] },
        { kind: "STAR", type: "red_dwarf", name: "Ab", orbit: 8 },
    ] }];
    assert.doesNotThrow(() => parseBodyTree(tree(2), "Zone"));
    assert.throws(() => parseBodyTree(tree(71.7), "Zone"), { message: "A planet circling one star of a group must orbit within a third of the distance between the group's stars." });
});

test("parseBodyTree refuses a new system whose planet orbits among its group of stars", () => {
    const tree = (planetOrbit: number) => [{ kind: "BARYCENTER", type: "stars", children: [
        { kind: "STAR", type: "orange", name: "Aa", orbit: 0.5 },
        { kind: "STAR", type: "red_dwarf", name: "Ab", orbit: 1 },
        { kind: "PLANET", type: "rocky", radiusKm: 6000, orbit: planetOrbit },
    ] }];
    assert.doesNotThrow(() => parseBodyTree(tree(3), "Zone"));
    assert.throws(() => parseBodyTree(tree(0.8), "Zone"), { message: "A planet must orbit further than its stars." });
});

test("a place's slug is never a number, which its address would read as an id", () => {
    assert.equal(placeSlugFor("47", undefined), null);
    assert.equal(placeSlugFor("M 13", undefined), "m_13");
    assert.equal(placeSlugFor("47", "cluster_47"), "cluster_47");
    assert.throws(() => parsePlace({ slug: "47" }, true, "LANDMARK"), /at least one letter/);
});

test("a wiki error sent with HTTP 200 is a failure, not an empty page", async (t) => {
    const { WikiFetchError, fetchFileUrl, fetchLinksHere, fetchPageIntro } = await import("../src/wiki/wiki.client.js");
    t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ error: { code: "ratelimited", info: "Too many requests" } })));
    for (const ask of [fetchPageIntro, fetchFileUrl, fetchLinksHere]) {
        await assert.rejects(ask("Barbona"), (e: Error) => e instanceof WikiFetchError && /Too many requests/.test(e.message));
    }
});

test("a group may have three or more members, each judged by its nearest neighbour", () => {
    const star = (orbit: number, children: unknown[] = []) => ({ kind: "STAR", type: "orange", orbit, children });
    const tree = (...stars: unknown[]) => [{ kind: "BARYCENTER", type: "stars", children: stars }];
    const circling = (orbit: number) => [{ ...planet, orbit }];
    // The planet's star is 9 from the second and 4 from the third
    assert.doesNotThrow(() => parseBodyTree(tree(star(1, circling(1.3)), star(8), star(3))));
    assert.throws(() => parseBodyTree(tree(star(1, circling(2)), star(8), star(3))), /circling one star of a group/);
    // Round the farther star, only its own neighbours count
    assert.doesNotThrow(() => parseBodyTree(tree(star(1), star(8, circling(2.9)), star(3))));
    // A third star added too close in is refused as the star's fault
    const at = (id: number, orbit: number, children?: unknown[]) => ({ id, kind: "STAR" as const, type: "orange", orbit, children: children as never });
    assert.throws(() => checkOneOfGroupZone("stars", [at(1, 1, [{ id: 9, kind: "PLANET", type: "rocky", orbit: 2 }]), at(2, 8), at(3, 3)], 3), /Stars in a group must be at least three times/);
});
