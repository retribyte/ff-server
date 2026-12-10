import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { normalizeSlug } from "../utils/slug.js";
import { MAP_BUCKETS } from "../wiki/wiki.client.js";
import {
    BODIES_PER_PLACE,
    GalaxyInputError,
    PLACES_PER_USER,
    RESERVED_PLACE_SLUGS,
    checkBeltWidth,
    checkNotDesignation,
    componentCount,
    designationLike,
    isId,
    checkClearance,
    checkPairZone,
    checkPlacement,
    parseBody,
    parseBodyTree,
    parsePlace,
    slugFor,
    type BodyInput,
    type BodyTreeInput,
    type PlaceInput,
    type ZoneNode,
} from "./galaxy.validation.js";

// The galaxy map (tables map_places, map_bodies, map_travelogue). A place is a system
// or a landmark; a system holds its star and what orbits it. Ownership is the place's:
// the controller checks creator-or-admin against `creatorId` before calling a write.

/** The name or slug is taken (409). */
export class GalaxyConflictError extends Error {}

type Tx = Prisma.TransactionClient;

const CREATOR_SELECT = { select: { id: true, username: true, icon: true } };
const BODY_ORDER = [{ parentId: { sort: "asc" as const, nulls: "first" as const } }, { orbit: "asc" as const }, { id: "asc" as const }];
const PLACE_INCLUDE = { creator: CREATOR_SELECT, bodies: { orderBy: BODY_ORDER } };

async function assertPlaceSlugFree(tx: Tx, slug: string | null | undefined, exceptId?: number) {
    if (!slug) return;
    if (RESERVED_PLACE_SLUGS.includes(slug)) throw new GalaxyInputError(`The address /galaxy/${slug} belongs to the site: give the place another slug`);
    const taken = await tx.mapPlace.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (taken && taken.id !== exceptId) throw new GalaxyConflictError(`'${taken.name}' is already on the map as '${slug}'`);
}

async function assertBodySlugFree(tx: Tx, slug: string | null | undefined, exceptId?: number) {
    if (!slug) return;
    const taken = await tx.mapBody.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (taken && taken.id !== exceptId) throw new GalaxyConflictError(`'${taken.name}' is already on the map as '${slug}'`);
}

type PlaceRow = Prisma.MapPlaceGetPayload<{ include: typeof PLACE_INCLUDE }>;

/**
 * Gives each place and body its `wiki`: the wiki's row for the same slug (page_name,
 * image, intro, faction and the rest of its infobox), or null. Read from the wiki cache
 * only, which `npm run refresh:wiki-cache` fills: the map never waits on the wiki.
 */
async function withWiki(places: PlaceRow[]) {
    const slugs = places.flatMap((place) => [place.slug, ...place.bodies.map((body) => body.slug)]).filter((slug): slug is string => !!slug);
    const rows = slugs.length ? await prisma.wikiCache.findMany({ where: { bucket: { in: [...MAP_BUCKETS] }, slug: { in: slugs }, data: { not: Prisma.DbNull } } }) : [];
    const bySlug = new Map(rows.map((row) => [row.slug, row.data as Record<string, unknown>]));
    const wikiOf = (slug: string | null) => (slug ? (bySlug.get(slug) ?? null) : null);
    return places.map((place) => ({ ...place, wiki: wikiOf(place.slug), bodies: place.bodies.map((body) => ({ ...body, wiki: wikiOf(body.slug) })) }));
}

/** Every place with its bodies (flat, each with its parentId), travelogue and wiki rows: what the map draws and searches. */
async function getAllPlaces() {
    const places = await withWiki(await prisma.mapPlace.findMany({ include: PLACE_INCLUDE, orderBy: { id: "asc" } }));
    const tags = await traveloguesOf(places.map((place) => place.id));
    return places.map((place) => ({ ...place, travelogue: tags.get(place.id) ?? [] }));
}

/** Campaign order, as ff-site's `seasonOrder`: FF seasons by number, then other campaigns by title, then none. */
function compareSeasons(a: string | null | undefined, b: string | null | undefined): number {
    const rank = (title: string | null | undefined): [number, string] => {
        if (!title) return [2, ""];
        const ff = /^FF(\d+)$/.exec(title);
        return ff ? [0, ff[1].padStart(3, "0")] : [1, title];
    };
    const [ra, ka] = rank(a);
    const [rb, kb] = rank(b);
    return ra - rb || ka.localeCompare(kb);
}

/** The tags of these places by place id, each with the episode it names (null if that episode is gone), in episode order. */
async function traveloguesOf(placeIds: number[]) {
    const tags = await prisma.travelogueTag.findMany({ where: { placeId: { in: placeIds } }, orderBy: { id: "asc" } });
    const episodes = await prisma.episode.findMany({
        where: { slug: { in: [...new Set(tags.map((tag) => tag.episodeSlug))] } },
        select: { slug: true, title: true, episode_no: true, reconstructed: true, seasonTitle: true, season: { select: { slug: true } } },
    });
    const bySlug = new Map(episodes.map(({ season, ...episode }) => [episode.slug, { ...episode, seasonSlug: season.slug }]));
    const rows = tags
        .map((tag) => ({ id: tag.id, placeId: tag.placeId, bodyId: tag.bodyId, creatorId: tag.creatorId, episodeSlug: tag.episodeSlug, episode: bySlug.get(tag.episodeSlug) ?? null }))
        .sort((a, b) => compareSeasons(a.episode?.seasonTitle, b.episode?.seasonTitle) || (a.episode?.episode_no ?? 0) - (b.episode?.episode_no ?? 0));
    const byPlace = new Map<number, Omit<(typeof rows)[number], "placeId">[]>();
    for (const { placeId, ...row } of rows) byPlace.set(placeId, [...(byPlace.get(placeId) ?? []), row]);
    return byPlace;
}

const travelogueOf = async (placeId: number) => (await traveloguesOf([placeId])).get(placeId) ?? [];

async function withTravelogue(place: PlaceRow | null) {
    return place ? { ...(await withWiki([place]))[0], travelogue: await travelogueOf(place.id) } : null;
}

async function getPlaceById(id: number) {
    return await withTravelogue(await prisma.mapPlace.findUnique({ where: { id }, include: PLACE_INCLUDE }));
}

async function getPlaceBySlug(slug: string) {
    const place = await prisma.mapPlace.findUnique({ where: { slug }, include: PLACE_INCLUDE });
    if (place || normalizeSlug(slug) === slug) return await withTravelogue(place);
    return await withTravelogue(await prisma.mapPlace.findUnique({ where: { slug: normalizeSlug(slug) }, include: PLACE_INCLUDE }));
}

/** What a system's designations start with: its primary's name, else the system's (null while neither has one). */
async function stemOf(tx: Tx, placeId: number) {
    const primary = await tx.mapBody.findFirst({ where: { placeId, parentId: null }, select: { name: true } });
    return primary?.name ?? (await tx.mapPlace.findUnique({ where: { id: placeId }, select: { name: true } }))?.name ?? null;
}

/**
 * After a rename that changed what designations start with (`before` -> the stem now),
 * refuses it if a body's own name would read as one of the new designations.
 */
async function checkStemChange(tx: Tx, placeId: number, before: string | null) {
    const stem = await stemOf(tx, placeId);
    if (!stem || stem === before) return;
    const bodies = await tx.mapBody.findMany({ where: { placeId, parentId: { not: null }, name: { not: null } }, select: { name: true } });
    const clash = bodies.find((b) => designationLike(b.name!, stem));
    if (clash) throw new GalaxyInputError(`With that name, '${clash.name}' would read like one of the system's designations: rename that body first`);
}

/** Just enough of a place to check who owns it. */
async function getPlaceOwner(id: number) {
    return await prisma.mapPlace.findUnique({ where: { id }, select: { id: true, kind: true, creatorId: true } });
}

/** A body with its place's kind and owner. */
async function getBodyOwner(id: number) {
    const body = await prisma.mapBody.findUnique({ where: { id }, select: { id: true, kind: true, placeId: true, place: { select: { creatorId: true } } } });
    return body ? { id: body.id, kind: body.kind, placeId: body.placeId, creatorId: body.place.creatorId } : null;
}

async function createBodyTree(tx: Tx, placeId: number, parentId: number | null, node: BodyTreeInput) {
    const { children, ...fields } = node;
    const slug = slugFor(fields.name, fields.slug);
    await assertBodySlugFree(tx, slug);
    const body = await tx.mapBody.create({ data: { ...fields, slug, placeId, parentId } });
    for (const child of children) await createBodyTree(tx, placeId, body.id, child);
}

/**
 * A new place, with its bodies when it is a system (`bodies: [star]`, the rest under
 * `children`), in one transaction: a system never exists without its star.
 */
async function createPlace(body: unknown, creatorId: number) {
    const fields = parsePlace(body) as PlaceInput;
    const bodies = (body as { bodies?: unknown }).bodies;
    let star: BodyTreeInput | null = null;
    if (fields.kind === "SYSTEM") star = parseBodyTree(bodies, fields.name ?? null);
    else if (bodies !== undefined && !(Array.isArray(bodies) && bodies.length === 0)) throw new GalaxyInputError("A landmark has no bodies");

    const id = await prisma.$transaction(async (tx) => {
        // Locks the member's row, so two adds at once cannot both pass the count
        await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${creatorId} FOR NO KEY UPDATE`;
        if ((await tx.mapPlace.count({ where: { creatorId } })) >= PLACES_PER_USER) throw new GalaxyInputError(`One member can add at most ${PLACES_PER_USER} places`);
        const slug = slugFor(fields.name, fields.slug);
        await assertPlaceSlugFree(tx, slug);
        const place = await tx.mapPlace.create({ data: { ...fields, slug, creatorId } });
        if (star) await createBodyTree(tx, place.id, null, star);
        return place.id;
    });
    return (await getPlaceById(id))!;
}

/**
 * Edits a place. A stored slug never changes by itself; a place that had no name gets
 * its slug when it gets one, and its unnamed star takes the same name.
 */
async function updatePlace(id: number, body: unknown) {
    await prisma.$transaction(async (tx) => {
        const place = await tx.mapPlace.findUniqueOrThrow({ where: { id } });
        const fields = parsePlace(body, true, place.kind);
        const stemBefore = await stemOf(tx, id);
        if (fields.slug === undefined && !place.slug && fields.name) fields.slug = slugFor(fields.name, null);
        if (fields.slug !== undefined) await assertPlaceSlugFree(tx, fields.slug, id);
        await tx.mapPlace.update({ where: { id }, data: fields });
        if (!place.name && fields.name) {
            // The primary, when it is an unnamed star (an unnamed pair of stars goes by the system's name anyway)
            const star = await tx.mapBody.findFirst({ where: { placeId: id, parentId: null, kind: "STAR", name: null } });
            if (star) {
                const slug = slugFor(fields.name, null);
                await assertBodySlugFree(tx, slug, star.id);
                await tx.mapBody.update({ where: { id: star.id }, data: { name: fields.name, slug } });
            }
        }
        if (fields.name !== undefined) await checkStemChange(tx, id, stemBefore);
    });
    return (await getPlaceById(id))!;
}

async function deletePlace(id: number): Promise<void> {
    await prisma.mapPlace.delete({ where: { id } });
}

/** Adds one body to a system, under `parentId`. */
async function createBody(placeId: number, body: unknown) {
    const fields = parseBody(body) as BodyInput;
    const parentId = (body as { parentId?: unknown }).parentId ?? null;
    if (parentId !== null && !isId(parentId)) throw new GalaxyInputError("parentId must be a body's id");
    if (fields.kind === "BARYCENTER") throw new GalaxyInputError("A pair is made from one of its stars or planets: POST /galaxy/bodies/:id/pair");
    return await prisma.$transaction(async (tx) => {
        const place = await tx.mapPlace.findUniqueOrThrow({ where: { id: placeId }, select: { kind: true } });
        if (place.kind !== "SYSTEM") throw new GalaxyInputError("Only a system has bodies");
        if ((await tx.mapBody.count({ where: { placeId } })) >= BODIES_PER_PLACE) throw new GalaxyInputError(`A system has at most ${BODIES_PER_PLACE} bodies`);
        // The primary is made with its system, so nothing added later may be parentless
        if (parentId === null) throw new GalaxyInputError("Send parentId: a system has one primary, made with it");
        const parent = await tx.mapBody.findFirst({ where: { id: parentId as number, placeId }, select: { kind: true, type: true, radiusKm: true } });
        if (!parent) throw new GalaxyInputError("parentId is not a body of this system");
        checkPlacement(fields, parent);
        checkClearance(fields, parent);
        checkNotDesignation(fields.name, await stemOf(tx, placeId), fields.kind);
        const slug = slugFor(fields.name, fields.slug);
        await assertBodySlugFree(tx, slug);
        const created = await tx.mapBody.create({ data: { ...fields, slug, placeId, parentId: parentId as number } });
        await checkZonesAround(tx, created.id);
        return created;
    });
}

/** A barycenter's children for `checkPairZone`, an inner pair's own children with them. */
async function zoneChildren(tx: Prisma.TransactionClient, barycenterId: number): Promise<ZoneNode[]> {
    const kids: ZoneNode[] = await tx.mapBody.findMany({ where: { parentId: barycenterId }, select: { id: true, kind: true, type: true, orbit: true, width: true } });
    for (const k of kids) if (k.kind === "BARYCENTER") k.children = await zoneChildren(tx, k.id!);
    return kids;
}

/**
 * Checks the pair zone (`checkPairZone`) round `bodyId`'s barycenter, if it has one, after it was
 * added or moved; and when that barycenter is itself one of an outer pair, that pair's too, since
 * the inner pair's reach changed with it. Run after the write, inside its transaction, so a
 * refusal undoes it.
 */
async function checkZonesAround(tx: Prisma.TransactionClient, bodyId: number) {
    let changed = await tx.mapBody.findUniqueOrThrow({ where: { id: bodyId }, select: { id: true, parentId: true } });
    while (changed.parentId !== null) {
        const parent = await tx.mapBody.findUniqueOrThrow({ where: { id: changed.parentId }, select: { id: true, kind: true, type: true, parentId: true } });
        if (parent.kind !== "BARYCENTER") return;
        checkPairZone(parent.type, await zoneChildren(tx, parent.id), changed.id);
        changed = parent;
    }
}

/** Edits a body. Its slug follows the rule in updatePlace. */
async function updateBody(id: number, body: unknown) {
    return await prisma.$transaction(async (tx) => {
        const current = await tx.mapBody.findUniqueOrThrow({ where: { id }, include: { parent: { select: { kind: true, type: true, radiusKm: true } } } });
        const fields = parseBody(body, true, current.kind, current.type);
        if (fields.orbit !== undefined || fields.ordinal !== undefined) checkPlacement({ ...current, ...fields }, current.parent);
        // A new orbit, or a new type (which changes a moon's density), must still clear the planet
        if (fields.orbit !== undefined || fields.type !== undefined) checkClearance({ ...current, ...fields }, current.parent);
        if (current.kind === "BELT" && (fields.width !== undefined || fields.orbit !== undefined)) checkBeltWidth(fields.width ?? current.width, fields.orbit ?? current.orbit);
        if (fields.name && current.parentId !== null) checkNotDesignation(fields.name, await stemOf(tx, current.placeId), current.kind);
        if (fields.slug === undefined && !current.slug && fields.name) fields.slug = slugFor(fields.name, null);
        if (fields.slug !== undefined) await assertBodySlugFree(tx, fields.slug, id);
        const stemBefore = current.parentId === null && fields.name !== undefined ? await stemOf(tx, current.placeId) : null;
        const updated = await tx.mapBody.update({ where: { id }, data: fields });
        if (fields.orbit !== undefined || fields.width !== undefined) await checkZonesAround(tx, id);
        if (current.parentId === null && fields.name !== undefined) await checkStemChange(tx, current.placeId, stemBefore);
        return updated;
    });
}

/**
 * Makes a star or planet one of a co-equal pair: a barycenter takes its place in the
 * tree (its parent, orbit and, for a planet, its planet number), the body orbits the
 * barycenter at `orbit`, and `companion` (a body of the same kind, with its own `orbit`
 * round the barycenter) joins it. With `circumbinary`, what orbited the body and may
 * orbit the pair (a star's planets, belts and stations; a planet's moons, rings and
 * stations) moves to the barycenter; otherwise it stays with the body. Answers the place.
 */
async function pairBody(id: number, body: unknown) {
    const o = (typeof body === "object" && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
    const placeId = await prisma.$transaction(async (tx) => {
        const current = await tx.mapBody.findUniqueOrThrow({ where: { id }, include: { parent: { select: { kind: true, type: true } } } });
        if (current.kind !== "STAR" && current.kind !== "PLANET") throw new GalaxyInputError("Only a star or a planet can be one of a pair");
        if (current.parent?.kind === "BARYCENTER" && current.parent.type === (current.kind === "STAR" ? "stars" : "planets")) {
            throw new GalaxyInputError("That body is already one of a pair");
        }
        if (typeof o.orbit !== "number" || !Number.isFinite(o.orbit) || o.orbit <= 0 || o.orbit > 1e9) throw new GalaxyInputError("Send orbit: the body's distance from the pair's barycenter");
        const companion = parseBody(o.companion) as BodyInput;
        if (companion.kind !== current.kind) throw new GalaxyInputError(`The companion must be a ${current.kind.toLowerCase()} too`);
        if (companion.orbit === null) throw new GalaxyInputError("The companion needs an orbit round the barycenter");
        if (companion.ordinal) throw new GalaxyInputError("One of a pair of planets has no ordinal: the pair takes the planet number");
        if ((await tx.mapBody.count({ where: { placeId: current.placeId } })) + 2 > BODIES_PER_PLACE) throw new GalaxyInputError(`A system has at most ${BODIES_PER_PLACE} bodies`);
        checkNotDesignation(companion.name, await stemOf(tx, current.placeId), companion.kind);
        const type = current.kind === "STAR" ? "stars" : "planets";
        const barycenter = await tx.mapBody.create({
            data: { placeId: current.placeId, parentId: current.parentId, kind: "BARYCENTER", type, orbit: current.orbit, ordinal: current.ordinal },
        });
        await tx.mapBody.update({ where: { id }, data: { parentId: barycenter.id, orbit: o.orbit, ordinal: null } });
        const slug = slugFor(companion.name, companion.slug);
        await assertBodySlugFree(tx, slug);
        await tx.mapBody.create({ data: { ...companion, slug, placeId: current.placeId, parentId: barycenter.id } });
        if (o.circumbinary === true) {
            const kinds = current.kind === "STAR" ? (["PLANET", "BELT", "STATION"] as const) : (["MOON", "BELT", "STATION"] as const);
            await tx.mapBody.updateMany({ where: { parentId: id, kind: { in: [...kinds] } }, data: { parentId: barycenter.id } });
        }
        // What now circles both must be outside the two (and the new pair inside any pair it is one of)
        checkPairZone(type, await zoneChildren(tx, barycenter.id));
        await checkZonesAround(tx, barycenter.id);
        return current.placeId;
    });
    return (await getPlaceById(placeId))!;
}

/**
 * Deletes a body and everything that orbits it. A system keeps its primary. Deleting
 * one of a pair dissolves the pair: the other takes the barycenter's place in the tree
 * (its parent, orbit and planet number), and what orbited the pair, and any tag on it,
 * moves to the survivor. Nothing moved is re-checked against the survivor's size.
 */
async function deleteBody(id: number): Promise<void> {
    await prisma.$transaction(async (tx) => {
        const body = await tx.mapBody.findUniqueOrThrow({ where: { id }, select: { parentId: true } });
        if (body.parentId === null) throw new GalaxyInputError("A system keeps its primary: delete the system instead");
        await tx.mapBody.delete({ where: { id } });
        const pair = await tx.mapBody.findUnique({ where: { id: body.parentId }, include: { children: { select: { id: true, kind: true, type: true } } } });
        if (pair?.kind !== "BARYCENTER" || componentCount(pair.type, pair.children) !== 1) return;
        const survivor = pair.children.find((c) => componentCount(pair.type, [c]) === 1)!;
        await tx.mapBody.updateMany({ where: { parentId: pair.id, id: { not: survivor.id } }, data: { parentId: survivor.id } });
        await tx.travelogueTag.updateMany({ where: { bodyId: pair.id }, data: { bodyId: survivor.id } });
        await tx.mapBody.update({
            where: { id: survivor.id },
            data: { parentId: pair.parentId, orbit: pair.orbit, ...(survivor.kind === "PLANET" && { ordinal: pair.ordinal }) },
        });
        await tx.mapBody.delete({ where: { id: pair.id } });
    });
}

/** Tags an episode (by slug) on a place, or on one of its bodies. Null if there is no such episode. */
async function createTravelogueTag(placeId: number, body: unknown, creatorId: number) {
    const o = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
    if (typeof o.episode !== "string" || !o.episode) throw new GalaxyInputError("Send episode: the episode's slug");
    const bodyId = o.bodyId ?? null;
    if (bodyId !== null && !isId(bodyId)) throw new GalaxyInputError("bodyId must be a body's id");
    const episode =
        (await prisma.episode.findUnique({ where: { slug: o.episode }, select: { slug: true } })) ??
        (await prisma.episode.findUnique({ where: { slug: normalizeSlug(o.episode) }, select: { slug: true } }));
    if (!episode) return null;
    if (bodyId !== null && !(await prisma.mapBody.findFirst({ where: { id: bodyId as number, placeId }, select: { id: true } }))) {
        throw new GalaxyInputError("bodyId is not a body of this place");
    }
    const where = { placeId, bodyId: bodyId as number | null, episodeSlug: episode.slug };
    const tag = await prisma.$transaction(async (tx) => {
        // Locks the place's row, so two taps at once cannot both pass the duplicate check
        await tx.$executeRaw`SELECT 1 FROM map_places WHERE id = ${placeId} FOR NO KEY UPDATE`;
        if (await tx.travelogueTag.findFirst({ where, select: { id: true } })) throw new GalaxyConflictError("That episode is already tagged here");
        return await tx.travelogueTag.create({ data: { ...where, creatorId } });
    });
    return (await travelogueOf(placeId)).find((row) => row.id === tag.id)!;
}

/** A tag with its place's owner: the tagger, that owner or an admin may remove it. */
async function getTravelogueTag(id: number) {
    const tag = await prisma.travelogueTag.findUnique({ where: { id }, select: { id: true, creatorId: true, place: { select: { creatorId: true } } } });
    return tag ? { id: tag.id, creatorId: tag.creatorId, placeCreatorId: tag.place.creatorId } : null;
}

async function deleteTravelogueTag(id: number): Promise<void> {
    await prisma.travelogueTag.delete({ where: { id } });
}

export default {
    getAllPlaces,
    getPlaceById,
    getPlaceBySlug,
    getPlaceOwner,
    getBodyOwner,
    createPlace,
    updatePlace,
    deletePlace,
    createBody,
    updateBody,
    pairBody,
    deleteBody,
    createTravelogueTag,
    getTravelogueTag,
    deleteTravelogueTag,
};
