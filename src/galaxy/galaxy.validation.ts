import { MapBodyKind, MapPlaceKind, MapRegion } from "@prisma/client";
import { sanitizeText } from "../utils/sanitize.js";
import { isValidSlug, slugify } from "../utils/slug.js";

// No database access, so unit-testable. Key lists mirror ff-site's data.ts (STAR_TYPES, COMPOSITIONS):
// the site owns labels, colors and physics; the API only refuses unknown keys.

/** The message is shown to the member. */
export class GalaxyInputError extends Error {}

export const STAR_TYPES = ["red_dwarf", "orange", "sunlike", "white", "blue_giant", "red_giant", "neutron", "black_hole"];
export const COMPOSITIONS = ["rocky", "ocean", "gaia", "forest", "desert", "ice", "hell", "gas", "artificial"];
// No black hole: that is a system whose star is a black_hole
export const LANDMARK_CATEGORIES = ["landmark", "station", "cluster", "nebula"];

export const NAME_MAX = 100;
export const DESCRIPTION_MAX = 5000;
/** klyr from Sagittarius A. The disk ends at 43.7; halo objects sit a little outside it. */
export const MAP_RADIUS = 50;
/** Room for the 729 Core Worlds around Sagittarius A. */
export const BODIES_PER_PLACE = 1000;
export const PLACES_PER_USER = 500;
export const ORDINAL_MAX = 99;
export const MASS_SUN_MAX = 1e11;
/** The designation writes it in two digits (3016-02). */
export const ITERATION_MAX = 99;
/** Either way from the GUY epoch; some stations are millions of years old. */
export const BUILT_YEAR_MAX = 1_000_000_000;

/** int4 id columns. */
export const ID_MAX = 2_147_483_647;
export const isId = (value: unknown): value is number => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= ID_MAX;

/** Taken by the site's /galaxy/<slug> routes. */
export const RESERVED_PLACE_SLUGS = ["still"];

export const BARYCENTER_TYPES = ["stars", "planets"];

export interface Orbiter {
    kind: MapBodyKind;
    type: string;
}

/** null: the system's primary. */
const PARENTS: Record<string, (string | null)[]> = {
    STAR: [null, "STAR", "BARYCENTER:stars"],
    "BARYCENTER:stars": [null, "STAR", "BARYCENTER:stars"],
    // A group of planets takes a planet's slot
    "BARYCENTER:planets": ["STAR", "BARYCENTER:stars"],
    PLANET: ["STAR", "BARYCENTER:stars", "BARYCENTER:planets"],
    MOON: ["PLANET", "BARYCENTER:planets"],
    STATION: ["STAR", "PLANET", "MOON", "BARYCENTER:stars", "BARYCENTER:planets"],
    BELT: ["STAR", "PLANET", "MOON", "BARYCENTER:stars", "BARYCENTER:planets"],
};
const key = (b: Orbiter) => (b.kind === "BARYCENTER" ? `BARYCENTER:${b.type}` : b.kind);
const LABELS: Record<string, string> = { "BARYCENTER:stars": "a group of stars", "BARYCENTER:planets": "a group of planets" };
const label = (k: string) => LABELS[k] ?? `a ${k.toLowerCase()}`;

export function canOrbit(body: Orbiter, parent: Orbiter | null): boolean {
    return (PARENTS[key(body)] ?? []).includes(parent ? key(parent) : null);
}

export const mayBePrimary = (body: Orbiter) => canOrbit(body, null);

export interface BodyInput {
    kind: MapBodyKind;
    name: string | null;
    slug: string | null;
    type: string;
    radiusKm: number | null;
    /** Stars: in Suns; null = the type's default. */
    massSun: number | null;
    orbit: number | null;
    /** Belts: in the orbit's unit. */
    width: number | null;
    ordinal: number | null;
    builtYear: number | null;
    iteration: number | null;
    color: string | null;
    description: string | null;
}

export interface BodyTreeInput extends BodyInput {
    children: BodyTreeInput[];
}

export interface PlaceInput {
    kind: MapPlaceKind;
    name: string | null;
    slug: string | null;
    x: number;
    y: number;
    z: number;
    region: MapRegion | null;
    category: string | null;
    description: string | null;
}

type Fields = Record<string, unknown>;

function asObject(body: unknown, what: string): Fields {
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new GalaxyInputError(`Send ${what} as a JSON object`);
    return body as Fields;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
    if (typeof value !== "string" || !allowed.includes(value as T)) throw new GalaxyInputError(`${field} must be one of: ${allowed.join(", ")}`);
    return value as T;
}

/** null and "" both mean no name. */
function parseName(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string") throw new GalaxyInputError("name must be text");
    const name = value.trim();
    if (name.length > NAME_MAX) throw new GalaxyInputError(`A name has at most ${NAME_MAX} characters`);
    return name || null;
}

/** One character would read as a designation's letter or numeral (Vortox-A). */
function checkPrimaryName(name: string | null) {
    if (name && [...name].length < 2) throw new GalaxyInputError("A star or system's name needs at least two characters");
}

/** Sol-3, Sol-3a, Sol-V, Sol-IX.1, Sol.3016-02, Vortox-AB; not "Sol-Runner". */
export function designationLike(name: string, stem: string | null): boolean {
    if (!stem || name.length <= stem.length || name.slice(0, stem.length).toLowerCase() !== stem.toLowerCase()) return false;
    return /^(-(\d|[IVXLCDM]+(?![A-Za-z])|[A-Z]{1,3}(?![A-Za-z]))|\.-?\d)/.test(name.slice(stem.length));
}

/** Such a body should be left unnamed instead. The primary is exempt: its name is the stem. */
export function checkNotDesignation(name: string | null | undefined, stem: string | null, kind: MapBodyKind) {
    if (!name || !designationLike(name, stem)) return;
    if (kind === "STATION") throw new GalaxyInputError(`'${name}' is written like a designation. A station's designation comes from its builtYear and iteration: give it a name of its own`);
    throw new GalaxyInputError(`'${name}' is written like a designation. Leave the name empty and the ${kind.toLowerCase()} goes by its designation${kind === "PLANET" ? " (set its ordinal for the planet number)" : ""}`);
}

function parseSlug(value: unknown): string | null {
    if (value === null || value === "") return null;
    if (typeof value !== "string" || !isValidSlug(value) || value.length > NAME_MAX) throw new GalaxyInputError("slug must be lowercase letters and digits joined by underscores");
    return value;
}

function parseDescription(value: unknown): string | null {
    if (value === null || value === undefined) return null;
    if (typeof value !== "string") throw new GalaxyInputError("description must be text");
    if (value.length > DESCRIPTION_MAX) throw new GalaxyInputError(`A description has at most ${DESCRIPTION_MAX} characters`);
    return sanitizeText(value).trim() || null;
}

function parseNumber(value: unknown, field: string): number {
    if (typeof value !== "number" || !Number.isFinite(value)) throw new GalaxyInputError(`${field} must be a number`);
    return value;
}

function parsePositive(value: unknown, field: string, max: number): number {
    const n = parseNumber(value, field);
    if (n <= 0 || n > max) throw new GalaxyInputError(`${field} must be above 0 and at most ${max}`);
    return n;
}

function parseColor(value: unknown): string | null {
    if (value === null || value === "") return null;
    if (typeof value !== "string" || !/^#[0-9a-fA-F]{6}$/.test(value)) throw new GalaxyInputError("color must look like #rrggbb");
    return value.toLowerCase();
}

/** None for a name with no letters or digits. */
export function slugFor(name: string | null, slug: string | null | undefined): string | null {
    if (slug) return slug;
    return name ? slugify(name) || null : null;
}

const allDigits = (slug: string) => /^\d+$/.test(slug);

/** GET /galaxy/places/:id reads a number as a row id, so a place never has one as its slug: a name like "47" gives none. */
export function placeSlugFor(name: string | null, slug: string | null | undefined): string | null {
    const out = slugFor(name, slug);
    return out && allDigits(out) ? null : out;
}

/** z defaults to the disk's plane. */
function parsePosition(o: Fields): { x: number; y: number; z: number } {
    const x = parseNumber(o.x, "x");
    const y = parseNumber(o.y, "y");
    const z = o.z === undefined ? 0 : parseNumber(o.z, "z");
    if (Math.hypot(x, y, z) > MAP_RADIUS) throw new GalaxyInputError("That position is outside the galaxy");
    return { x, y, z };
}

/** `partial` (an edit): only sent fields are checked; `kind` is fixed; a position needs both x and y. */
export function parsePlace(body: unknown, partial = false, kind?: MapPlaceKind): Partial<PlaceInput> {
    const o = asObject(body, "the place");
    const out: Partial<PlaceInput> = {};
    if (partial) {
        if (o.kind !== undefined && o.kind !== kind) throw new GalaxyInputError("A place cannot change its kind");
    } else {
        kind = oneOf(o.kind, Object.values(MapPlaceKind), "kind");
        out.kind = kind;
    }
    if (!partial || o.name !== undefined) {
        out.name = parseName(o.name);
        if (!out.name && kind === "LANDMARK") throw new GalaxyInputError("A landmark needs a name");
        if (kind === "SYSTEM") checkPrimaryName(out.name);
    }
    if (o.slug !== undefined) out.slug = parseSlug(o.slug);
    if (out.slug && allDigits(out.slug)) throw new GalaxyInputError("A place's slug needs at least one letter");
    if (!partial || o.x !== undefined || o.y !== undefined || o.z !== undefined) Object.assign(out, parsePosition(o));
    // An exact position clears region-only precision
    const moved = partial && out.x !== undefined;
    if (!partial || o.region !== undefined || moved) out.region = o.region === null || o.region === undefined ? null : oneOf(o.region, Object.values(MapRegion), "region");
    if (!partial || o.category !== undefined) {
        if (kind === "LANDMARK") out.category = o.category === null || o.category === undefined ? "landmark" : oneOf(o.category, LANDMARK_CATEGORIES, "category");
        else if (o.category !== null && o.category !== undefined) throw new GalaxyInputError("Only a landmark has a category");
        else out.category = null;
    }
    if (!partial || o.description !== undefined) out.description = parseDescription(o.description);
    return out;
}

/** `partial` (an edit): only sent fields are checked; `kind` and the parent are fixed. */
export function parseBody(body: unknown, partial = false, kind?: MapBodyKind, currentType?: string): Partial<BodyInput> {
    const o = asObject(body, "the body");
    const out: Partial<BodyInput> = {};
    if (partial) {
        if (o.kind !== undefined && o.kind !== kind) throw new GalaxyInputError("A body cannot change its kind");
        if (o.parentId !== undefined) throw new GalaxyInputError("A body cannot move to another parent");
    } else {
        kind = oneOf(o.kind, Object.values(MapBodyKind), "kind");
        out.kind = kind;
    }
    const star = kind === "STAR";
    const barycenter = kind === "BARYCENTER";
    if (!partial || o.name !== undefined) {
        out.name = parseName(o.name);
        if (!out.name && kind === "STATION") throw new GalaxyInputError("A station needs a name");
        if (star || barycenter) checkPrimaryName(out.name);
    }
    if (o.slug !== undefined) out.slug = parseSlug(o.slug);
    if (!partial || o.type !== undefined) {
        if (barycenter && partial && o.type !== currentType) throw new GalaxyInputError("A barycenter cannot change between stars and planets");
        if (kind === "STATION" && (o.type === undefined || o.type === null)) out.type = "artificial";
        else if (kind === "BELT" && (o.type === undefined || o.type === null)) out.type = "rocky";
        else out.type = oneOf(o.type, star ? STAR_TYPES : barycenter ? BARYCENTER_TYPES : COMPOSITIONS, "type");
    }
    const type = out.type ?? currentType;
    if (!partial || o.radiusKm !== undefined) {
        if (kind === "BELT" || barycenter) {
            if (o.radiusKm !== null && o.radiusKm !== undefined) throw new GalaxyInputError(barycenter ? "A barycenter has no radiusKm" : "A belt has a width, not a radiusKm");
            out.radiusKm = null;
        } else if (o.radiusKm === null || o.radiusKm === undefined) {
            if (kind === "PLANET" || kind === "MOON") throw new GalaxyInputError(`A ${kind.toLowerCase()} needs a radiusKm`);
            out.radiusKm = null;
        } else out.radiusKm = parsePositive(o.radiusKm, "radiusKm", 1e10);
    }
    if (!partial || o.massSun !== undefined) {
        if (o.massSun === null || o.massSun === undefined) out.massSun = null;
        else if (!star) throw new GalaxyInputError("Only a star has a massSun");
        else out.massSun = parsePositive(o.massSun, "massSun", MASS_SUN_MAX);
    }
    if (!partial || o.orbit !== undefined) {
        // Only the tree says whether it is the primary; checked there
        if ((star || (barycenter && type === "stars")) && (o.orbit === null || o.orbit === undefined)) out.orbit = null;
        else out.orbit = parsePositive(o.orbit, "orbit", 1e9);
    }
    if (!partial || o.width !== undefined) {
        if (kind !== "BELT") {
            if (o.width !== null && o.width !== undefined) throw new GalaxyInputError("Only a belt has a width");
            out.width = null;
        } else out.width = parsePositive(o.width, "width", 1e9);
    }
    // When both are sent; an edit checks the merged values
    checkBeltWidth(out.width, out.orbit);
    if (!partial || o.ordinal !== undefined) {
        if (o.ordinal === null || o.ordinal === undefined) out.ordinal = null;
        else if (kind !== "PLANET" && !(barycenter && type === "planets")) throw new GalaxyInputError("Only a planet (or a group of planets) has an ordinal");
        else if (!Number.isInteger(o.ordinal) || (o.ordinal as number) < 1 || (o.ordinal as number) > ORDINAL_MAX) throw new GalaxyInputError(`ordinal must be a whole number from 1 to ${ORDINAL_MAX}`);
        else out.ordinal = o.ordinal as number;
    }
    if (!partial || o.builtYear !== undefined) {
        if (o.builtYear === null || o.builtYear === undefined) out.builtYear = null;
        else if (kind !== "STATION") throw new GalaxyInputError("Only a station has a builtYear");
        else if (!Number.isInteger(o.builtYear) || Math.abs(o.builtYear as number) > BUILT_YEAR_MAX) throw new GalaxyInputError("builtYear must be a whole GUY year");
        else out.builtYear = o.builtYear as number;
    }
    if (!partial || o.iteration !== undefined) {
        if (o.iteration === null || o.iteration === undefined) out.iteration = null;
        else if (kind !== "STATION") throw new GalaxyInputError("Only a station has an iteration");
        else if (!Number.isInteger(o.iteration) || (o.iteration as number) < 1 || (o.iteration as number) > ITERATION_MAX) throw new GalaxyInputError(`iteration must be a whole number from 1 to ${ITERATION_MAX}`);
        else out.iteration = o.iteration as number;
    }
    if (!partial || o.color !== undefined) out.color = o.color === undefined ? null : parseColor(o.color);
    if (!partial || o.description !== undefined) out.description = parseDescription(o.description);
    return out;
}

/** `parent` null: the system's primary. */
export function checkPlacement(body: Orbiter & { orbit: number | null; ordinal?: number | null }, parent: Orbiter | null) {
    if (!canOrbit(body, parent)) throw new GalaxyInputError(orbitRule(body, parent));
    if (!parent && body.orbit !== null) throw new GalaxyInputError("The system's primary has no orbit");
    if (parent && body.orbit === null) throw new GalaxyInputError(`A ${body.kind === "STAR" ? "star" : "group"} that orbits something needs an orbit`);
    if (body.ordinal && parent && key(parent) === "BARYCENTER:planets") throw new GalaxyInputError("A planet in a group has no ordinal: the group takes the planet number");
}

/** Relative to rock. Copy of ff-site's `COMPOSITIONS` densities (data.ts): keep in step. */
export const DENSITY: Record<string, number> = { rocky: 1, ocean: 0.9, gaia: 1, forest: 1, desert: 1, ice: 0.35, hell: 1.1, gas: 0.24, artificial: 1 };

/** km; null when no limit applies (a planet group has no radius). Stations ignore the Roche limit. Same rule as ff-site's `satelliteRange`. */
export function innerLimitKm(body: { kind: MapBodyKind; type: string }, parent: { kind: MapBodyKind; type: string; radiusKm: number | null } | null): number | null {
    if (parent?.kind !== "PLANET" || !parent.radiusKm) return null;
    if (body.kind === "MOON") return 1.26 * parent.radiusKm * Math.cbrt((DENSITY[parent.type] ?? 1) / (DENSITY[body.type] ?? 1));
    if (body.kind === "STATION") return parent.radiusKm * 1.03;
    return null;
}

export function checkClearance(body: { kind: MapBodyKind; type: string; orbit: number | null }, parent: { kind: MapBodyKind; type: string; radiusKm: number | null } | null) {
    const limit = innerLimitKm(body, parent);
    if (limit === null || body.orbit === null || body.orbit >= limit - 1e-6) return;
    const at = Math.ceil(limit).toLocaleString("en-US");
    throw new GalaxyInputError(body.kind === "MOON" ? `A moon cannot orbit inside its planet's Roche limit: at least ${at} km out` : `A station cannot orbit inside its planet: at least ${at} km out`);
}

/** `[{...primary, children: [{...planet, children}]}]` */
export function parseBodyTree(value: unknown, placeName: string | null = null): BodyTreeInput {
    if (!Array.isArray(value) || value.length !== 1) throw new GalaxyInputError("A system needs its star: send bodies as [star], with what orbits it under children");
    let count = 0;
    let stem: string | null = null;
    const walk = (raw: unknown, parent: BodyInput | null): BodyTreeInput => {
        if (++count > BODIES_PER_PLACE) throw new GalaxyInputError(`A system has at most ${BODIES_PER_PLACE} bodies`);
        const o = asObject(raw, "each body");
        const body = parseBody(o) as BodyInput;
        checkPlacement(body, parent);
        checkClearance(body, parent);
        // As stemOf in the service
        if (!parent) stem = body.name ?? placeName;
        else checkNotDesignation(body.name, stem, body.kind);
        const children = o.children === undefined ? [] : o.children;
        if (!Array.isArray(children)) throw new GalaxyInputError("children must be a list of bodies");
        const tree = { ...body, children: children.map((child) => walk(child, body)) };
        if (body.kind === "BARYCENTER" && componentCount(body.type, tree.children) < 2) {
            throw new GalaxyInputError(`A group of ${body.type} needs at least two ${body.type} under children`);
        }
        if (body.kind === "BARYCENTER") checkGroupZone(body.type, tree.children);
        if (body.kind === "BARYCENTER") checkOneOfGroupZone(body.type, tree.children);
        return tree;
    };
    return walk(value[0], null);
}

/** `children` matter only for an inner group. */
export interface ZoneNode {
    id?: number;
    kind: MapBodyKind;
    type: string;
    orbit: number | null;
    width?: number | null;
    children?: ZoneNode[];
}

const isMember = (type: string, c: Orbiter) => componentCount(type, [c]) === 1;

function memberReach(m: ZoneNode): number {
    const own = m.kind === "BARYCENTER" ? Math.max(0, ...(m.children ?? []).filter((k) => isMember(m.type, k)).map(memberReach)) : 0;
    return (m.orbit ?? 0) + own;
}

const memberNoun = (type: string) => (type === "stars" ? "star" : "planet");

function zoneNoun(b: ZoneNode, groupType: string): string {
    if (b.kind === "BARYCENTER" || b.kind === "PLANET") return "planet";
    if (b.kind === "BELT") return groupType === "planets" ? "ring" : "belt";
    return b.kind.toLowerCase();
}

/**
 * A barycenter's group orbits inside everything else around it. `changedId` picks which refusal to give.
 * Same rule as ff-site's `groupZoneLimits`: keep in step.
 */
export function checkGroupZone(groupType: string, children: ZoneNode[], changedId?: number) {
    const members = children.filter((c) => isMember(groupType, c));
    const others = children.filter((c) => !isMember(groupType, c) && c.orbit !== null);
    if (!members.length || !others.length) return;
    const zone = Math.max(...members.map(memberReach));
    const inner = (o: ZoneNode) => o.orbit! - (o.kind === "BELT" ? (o.width ?? 0) / 2 : 0);
    const first = others.reduce((a, o) => (inner(o) < inner(a) ? o : a));
    if (inner(first) > zone) return;
    const paired = memberNoun(groupType);
    if (changedId !== undefined && members.some((m) => m.id === changedId)) throw new GalaxyInputError(`A ${paired} in a group must orbit closer than the group's first ${zoneNoun(first, groupType)}.`);
    const moved = others.find((o) => o.id === changedId && inner(o) <= zone) ?? first;
    throw new GalaxyInputError(`A ${zoneNoun(moved, groupType)} must orbit further than its ${groupType}.`);
}

/** Anything circling only one member of a group stays within this share of that member's distance to the nearest other. */
export const ONE_OF_GROUP_SHARE = 1 / 3;

/**
 * Two members count as their orbits' sum apart, as if on opposite sides of the barycenter.
 * Same rule as ff-site's `groupZoneLimits`: keep in step. `changedId` picks which refusal to give.
 */
export function checkOneOfGroupZone(groupType: string, children: ZoneNode[], changedId?: number) {
    const members = children.filter((c) => isMember(groupType, c));
    if (members.length < 2) return;
    const outer = (o: ZoneNode) => o.orbit! + (o.kind === "BELT" ? (o.width ?? 0) / 2 : 0);
    const far = members.flatMap((m) => {
        const nearest = Math.min(...members.filter((o) => o !== m).map((o) => (m.orbit ?? 0) + (o.orbit ?? 0)));
        return (m.children ?? []).filter((k) => k.orbit !== null && !(m.kind === "BARYCENTER" && isMember(m.type, k)) && outer(k) > nearest * ONE_OF_GROUP_SHARE + 1e-9);
    });
    if (!far.length) return;
    const noun = memberNoun(groupType);
    if (changedId !== undefined && members.some((m) => m.id === changedId)) {
        throw new GalaxyInputError(`${noun === "star" ? "Stars" : "Planets"} in a group must be at least three times as far apart as anything circling only one of them.`);
    }
    const moved = far.find((k) => k.id === changedId) ?? far[0];
    throw new GalaxyInputError(`A ${zoneNoun(moved, groupType)} circling one ${noun} of a group must orbit within a third of the distance between the group's ${groupType}.`);
}

export function componentCount(type: string, children: Orbiter[]): number {
    return children.filter((c) => (type === "stars" ? c.kind === "STAR" || (c.kind === "BARYCENTER" && c.type === "stars") : c.kind === "PLANET")).length;
}

export function checkBeltWidth(width: number | null | undefined, orbit: number | null | undefined) {
    if (width && orbit && width >= orbit * 2) throw new GalaxyInputError("A belt's width must be less than twice its orbit");
}

export function orbitRule(body: Orbiter, parent: Orbiter | null = null): string {
    if (!parent && !mayBePrimary(body)) return `A system's primary is a star or a group of stars, not ${label(key(body))}`;
    const parents = (PARENTS[key(body)] ?? []).filter((k): k is string => k !== null).map(label);
    const what = label(key(body));
    return `${what[0].toUpperCase()}${what.slice(1)} orbits ${parents.length > 1 ? `${parents.slice(0, -1).join(", ")} or ${parents.at(-1)}` : parents[0]}`;
}
