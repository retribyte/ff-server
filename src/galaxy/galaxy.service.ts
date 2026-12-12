import { Prisma } from "@prisma/client";
import { prisma } from "../db.js";
import { normalizeSlug } from "../utils/slug.js";
import { IMPORT_TX_OPTIONS } from "../utils/import.js";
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
    innerLimitKm,
    isId,
    checkClearance,
    checkOneOfGroupZone,
    checkGroupZone,
    checkPlacement,
    parseBody,
    parseBodyTree,
    parsePlace,
    placeSlugFor,
    slugFor,
    type BodyInput,
    type BodyTreeInput,
    type PlaceInput,
    type ZoneNode,
} from "./galaxy.validation.js";

// Ownership is the place's; the controller checks creator-or-admin before any write.

/** The name or slug is taken (409). */
export class GalaxyConflictError extends Error {}

type Tx = Prisma.TransactionClient;

/** Row lock on the place: changes to one system's tree run one at a time. Take it before reading what the change depends on. */
async function lockPlace(tx: Tx, placeId: number) {
    await tx.$executeRaw`SELECT 1 FROM map_places WHERE id = ${placeId} FOR NO KEY UPDATE`;
}

/** Locks the body's place. Read the body again afterwards: it may have changed while waiting. */
async function lockPlaceOf(tx: Tx, bodyId: number) {
    const { placeId } = await tx.mapBody.findUniqueOrThrow({ where: { id: bodyId }, select: { placeId: true } });
    await lockPlace(tx, placeId);
}

const CREATOR_SELECT = { select: { id: true, username: true, icon: true } };
const BODY_ORDER = [{ parentId: { sort: "asc" as const, nulls: "first" as const } }, { orbit: "asc" as const }, { id: "asc" as const }];
const PLACE_INCLUDE = { creator: CREATOR_SELECT, bodies: { orderBy: BODY_ORDER } };

async function assertPlaceSlugFree(tx: Tx, slug: string | null | undefined, exceptId?: number) {
    if (!slug) return;
    if (RESERVED_PLACE_SLUGS.includes(slug)) throw new GalaxyInputError(`The address /galaxy/${slug} belongs to the site: give the place another slug`);
    const taken = await tx.mapPlace.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (taken && taken.id !== exceptId) throw new GalaxyConflictError(`'${taken.name}' is already on the map as '${slug}'`);
}

/** Names don't repeat, whatever the slugs. Only a system's own primary may share its name. */
async function assertPlaceNameFree(tx: Tx, name: string | null | undefined, exceptId?: number) {
    if (!name) return;
    const same = { equals: name.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const place = await tx.mapPlace.findFirst({ where: { name: same, ...(exceptId !== undefined && { id: { not: exceptId } }) }, select: { name: true, kind: true } });
    if (place) throw new GalaxyConflictError(`A ${place.kind.toLowerCase()} named '${place.name}' already exists: names cannot repeat`);
    const body = await tx.mapBody.findFirst({
        where: { name: same, ...(exceptId !== undefined && { NOT: { placeId: exceptId, parentId: null } }) },
        select: { name: true, kind: true },
    });
    if (body) throw new GalaxyConflictError(`A ${body.kind === "BARYCENTER" ? "group" : body.kind.toLowerCase()} named '${body.name}' already exists: names cannot repeat`);
}

async function assertBodySlugFree(tx: Tx, slug: string | null | undefined, exceptId?: number) {
    if (!slug) return;
    const taken = await tx.mapBody.findUnique({ where: { slug }, select: { id: true, name: true } });
    if (taken && taken.id !== exceptId) throw new GalaxyConflictError(`'${taken.name}' is already on the map as '${slug}'`);
}

type PlaceRow = Prisma.MapPlaceGetPayload<{ include: typeof PLACE_INCLUDE }>;

/** Cache only (`npm run refresh:wiki-cache`), so the map never waits on the wiki. */
async function withWiki(places: PlaceRow[]) {
    const slugs = places.flatMap((place) => [place.slug, ...place.bodies.map((body) => body.slug)]).filter((slug): slug is string => !!slug);
    const rows = slugs.length ? await prisma.wikiCache.findMany({ where: { bucket: { in: [...MAP_BUCKETS] }, slug: { in: slugs }, data: { not: Prisma.DbNull } } }) : [];
    const bySlug = new Map(rows.map((row) => [row.slug, row.data as Record<string, unknown>]));
    const wikiOf = (slug: string | null) => (slug ? (bySlug.get(slug) ?? null) : null);
    return places.map((place) => ({ ...place, wiki: wikiOf(place.slug), bodies: place.bodies.map((body) => ({ ...body, wiki: wikiOf(body.slug) })) }));
}

async function getAllPlaces() {
    const places = await withWiki(await prisma.mapPlace.findMany({ include: PLACE_INCLUDE, orderBy: { id: "asc" } }));
    const tags = await traveloguesOf(places.map((place) => place.id));
    return places.map((place) => ({ ...place, travelogue: tags.get(place.id) ?? [] }));
}

/** Same order as ff-site's `seasonOrder`. */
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

/** `episode` is null if it is gone. */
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

/** The primary's name, else the system's. */
async function stemOf(tx: Tx, placeId: number) {
    const primary = await tx.mapBody.findFirst({ where: { placeId, parentId: null }, select: { name: true } });
    return primary?.name ?? (await tx.mapPlace.findUnique({ where: { id: placeId }, select: { name: true } }))?.name ?? null;
}

/** Refuses a change of stem (a rename, or a new primary) under which a body's own name would read as a designation. */
async function checkStemChange(tx: Tx, placeId: number, before: string | null) {
    const stem = await stemOf(tx, placeId);
    if (!stem || stem === before) return;
    const bodies = await tx.mapBody.findMany({ where: { placeId, parentId: { not: null }, name: { not: null } }, select: { name: true } });
    const clash = bodies.find((b) => designationLike(b.name!, stem));
    if (clash) throw new GalaxyInputError(`The system's designations would start with '${stem}', and '${clash.name}' would read like one of them: rename that body first`);
}

async function getPlaceOwner(id: number) {
    return await prisma.mapPlace.findUnique({ where: { id }, select: { id: true, kind: true, creatorId: true } });
}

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

/** One transaction: a system never exists without its star. */
async function createPlace(body: unknown, creatorId: number) {
    const fields = parsePlace(body) as PlaceInput;
    const bodies = (body as { bodies?: unknown }).bodies;
    let star: BodyTreeInput | null = null;
    if (fields.kind === "SYSTEM") star = parseBodyTree(bodies, fields.name ?? null);
    else if (bodies !== undefined && !(Array.isArray(bodies) && bodies.length === 0)) throw new GalaxyInputError("A landmark has no bodies");

    const id = await prisma.$transaction(async (tx) => {
        // Row lock, so concurrent adds can't both pass the count
        await tx.$executeRaw`SELECT 1 FROM "User" WHERE id = ${creatorId} FOR NO KEY UPDATE`;
        if ((await tx.mapPlace.count({ where: { creatorId } })) >= PLACES_PER_USER) throw new GalaxyInputError(`One member can add at most ${PLACES_PER_USER} places`);
        await assertPlaceNameFree(tx, fields.name);
        const slug = placeSlugFor(fields.name, fields.slug);
        await assertPlaceSlugFree(tx, slug);
        const place = await tx.mapPlace.create({ data: { ...fields, slug, creatorId } });
        if (star) await createBodyTree(tx, place.id, null, star);
        return place.id;
    }, IMPORT_TX_OPTIONS);
    return (await getPlaceById(id))!;
}

/** A rename keeps the stored slug, which changes only when sent. A place gets one when first named, and its unnamed star takes the name. */
async function updatePlace(id: number, body: unknown) {
    await prisma.$transaction(async (tx) => {
        await lockPlace(tx, id);
        const place = await tx.mapPlace.findUniqueOrThrow({ where: { id } });
        const fields = parsePlace(body, true, place.kind);
        if (fields.name !== place.name) await assertPlaceNameFree(tx, fields.name, id);
        const stemBefore = await stemOf(tx, id);
        if (fields.slug === undefined && !place.slug && fields.name) fields.slug = placeSlugFor(fields.name, null);
        if (fields.slug !== undefined) await assertPlaceSlugFree(tx, fields.slug, id);
        await tx.mapPlace.update({ where: { id }, data: fields });
        if (!place.name && fields.name) {
            // An unnamed group already goes by the system's name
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

async function createBody(placeId: number, body: unknown) {
    const fields = parseBody(body) as BodyInput;
    const parentId = (body as { parentId?: unknown }).parentId ?? null;
    if (parentId !== null && !isId(parentId)) throw new GalaxyInputError("parentId must be a body's id");
    if (fields.kind === "BARYCENTER") throw new GalaxyInputError("A group is made from one of its stars or planets: POST /galaxy/bodies/:id/group");
    return await prisma.$transaction(async (tx) => {
        await lockPlace(tx, placeId);
        const place = await tx.mapPlace.findUniqueOrThrow({ where: { id: placeId }, select: { kind: true } });
        if (place.kind !== "SYSTEM") throw new GalaxyInputError("Only a system has bodies");
        if ((await tx.mapBody.count({ where: { placeId } })) >= BODIES_PER_PLACE) throw new GalaxyInputError(`A system has at most ${BODIES_PER_PLACE} bodies`);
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

async function zoneChildren(tx: Prisma.TransactionClient, barycenterId: number): Promise<ZoneNode[]> {
    const kids: ZoneNode[] = await tx.mapBody.findMany({ where: { parentId: barycenterId }, select: { id: true, kind: true, type: true, orbit: true, width: true } });
    // A member's own children are what circles only that one of the group
    for (const k of kids) if (k.kind === "BARYCENTER" || k.kind === "STAR" || k.kind === "PLANET") k.children = await zoneChildren(tx, k.id!);
    return kids;
}

/** Also checks the outer group, whose reach changes with an inner group. Run inside the write's transaction so a refusal rolls it back. */
async function checkZonesAround(tx: Prisma.TransactionClient, bodyId: number) {
    await checkOneOfGroupZonesAbove(tx, bodyId);
    let changed = await tx.mapBody.findUniqueOrThrow({ where: { id: bodyId }, select: { id: true, parentId: true } });
    while (changed.parentId !== null) {
        const parent = await tx.mapBody.findUniqueOrThrow({ where: { id: changed.parentId }, select: { id: true, kind: true, type: true, parentId: true } });
        if (parent.kind !== "BARYCENTER") return;
        checkGroupZone(parent.type, await zoneChildren(tx, parent.id), changed.id);
        changed = parent;
    }
}

/** A body's orbit can break the one-of-a-group zone of any group above it, not just its parent's. */
async function checkOneOfGroupZonesAbove(tx: Prisma.TransactionClient, bodyId: number) {
    let up = (await tx.mapBody.findUniqueOrThrow({ where: { id: bodyId }, select: { parentId: true } })).parentId;
    while (up !== null) {
        const parent = await tx.mapBody.findUniqueOrThrow({ where: { id: up }, select: { id: true, kind: true, type: true, parentId: true } });
        if (parent.kind === "BARYCENTER") checkOneOfGroupZone(parent.type, await zoneChildren(tx, parent.id), bodyId);
        up = parent.parentId;
    }
}

type Sized = { kind: BodyInput["kind"]; type: string; radiusKm: number | null };

/** A planet that grows or changes density must still clear what orbits it. */
async function checkSatellitesClear(tx: Tx, planetId: number, before: Sized, after: Sized) {
    const satellites = await tx.mapBody.findMany({ where: { parentId: planetId, kind: { in: ["MOON", "STATION"] } }, select: { name: true, kind: true, type: true, orbit: true } });
    for (const s of satellites) {
        const limit = innerLimitKm(s, after);
        // A change that brings the limit no further out is never refused, even where an older row already breaks it
        if (limit === null || s.orbit === null || s.orbit >= limit - 1e-6 || limit <= (innerLimitKm(s, before) ?? 0)) continue;
        const km = (n: number) => Math.ceil(n).toLocaleString("en-US");
        throw new GalaxyInputError(`That would leave ${s.name ? `'${s.name}'` : `a ${s.kind.toLowerCase()}`} too close to the planet: it orbits at ${km(s.orbit)} km and would need at least ${km(limit)} km. Move it out first`);
    }
}

/** Slug rule as in updatePlace. */
async function updateBody(id: number, body: unknown) {
    return await prisma.$transaction(async (tx) => {
        await lockPlaceOf(tx, id);
        const current = await tx.mapBody.findUniqueOrThrow({ where: { id }, include: { parent: { select: { kind: true, type: true, radiusKm: true } } } });
        const fields = parseBody(body, true, current.kind, current.type);
        if (fields.orbit !== undefined || fields.ordinal !== undefined) checkPlacement({ ...current, ...fields }, current.parent);
        // A new type changes a moon's density, so it is re-checked too
        if (fields.orbit !== undefined || fields.type !== undefined) checkClearance({ ...current, ...fields }, current.parent);
        if (current.kind === "PLANET" && (fields.radiusKm !== undefined || fields.type !== undefined)) await checkSatellitesClear(tx, id, current, { ...current, ...fields });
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

/** A barycenter takes the body's place in the tree. `circumbinary`: what orbited the body moves to the barycenter. */
async function groupBody(id: number, body: unknown) {
    const o = (typeof body === "object" && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
    const placeId = await prisma.$transaction(async (tx) => {
        await lockPlaceOf(tx, id);
        const current = await tx.mapBody.findUniqueOrThrow({ where: { id }, include: { parent: { select: { kind: true, type: true } } } });
        if (current.kind !== "STAR" && current.kind !== "PLANET") throw new GalaxyInputError("Only a star or a planet can be part of a group");
        if (current.parent?.kind === "BARYCENTER" && current.parent.type === (current.kind === "STAR" ? "stars" : "planets")) {
            throw new GalaxyInputError("That body is already part of a group");
        }
        if (typeof o.orbit !== "number" || !Number.isFinite(o.orbit) || o.orbit <= 0 || o.orbit > 1e9) throw new GalaxyInputError("Send orbit: the body's distance from the group's barycenter");
        const companion = parseBody(o.companion) as BodyInput;
        if (companion.kind !== current.kind) throw new GalaxyInputError(`The companion must be a ${current.kind.toLowerCase()} too`);
        if (companion.orbit === null) throw new GalaxyInputError("The companion needs an orbit round the barycenter");
        if (companion.ordinal) throw new GalaxyInputError("A planet in a group has no ordinal: the group takes the planet number");
        if ((await tx.mapBody.count({ where: { placeId: current.placeId } })) + 2 > BODIES_PER_PLACE) throw new GalaxyInputError(`A system has at most ${BODIES_PER_PLACE} bodies`);
        const stemBefore = await stemOf(tx, current.placeId);
        checkNotDesignation(companion.name, stemBefore, companion.kind);
        const type = current.kind === "STAR" ? "stars" : "planets";
        const barycenter = await tx.mapBody.create({
            data: { placeId: current.placeId, parentId: current.parentId, kind: "BARYCENTER", type, orbit: current.orbit, ordinal: current.ordinal },
        });
        await tx.mapBody.update({ where: { id }, data: { parentId: barycenter.id, orbit: o.orbit, ordinal: null } });
        const slug = slugFor(companion.name, companion.slug);
        await assertBodySlugFree(tx, slug);
        await tx.mapBody.create({ data: { ...companion, slug, placeId: current.placeId, parentId: barycenter.id } });
        if (o.circumbinary === true) {
            const moving: Prisma.MapBodyWhereInput[] =
                current.kind === "STAR" ? [{ kind: { in: ["PLANET", "BELT", "STATION"] } }, { kind: "BARYCENTER", type: "planets" }] : [{ kind: { in: ["MOON", "BELT", "STATION"] } }];
            await tx.mapBody.updateMany({ where: { parentId: id, OR: moving }, data: { parentId: barycenter.id } });
        }
        const zone = await zoneChildren(tx, barycenter.id);
        checkGroupZone(type, zone);
        checkOneOfGroupZone(type, zone, id);
        await checkZonesAround(tx, barycenter.id);
        // An unnamed barycenter in the primary's place changes the stem
        await checkStemChange(tx, current.placeId, stemBefore);
        return current.placeId;
    });
    return (await getPlaceById(placeId))!;
}

/** Deleting all but one of a group dissolves it: the survivor takes the barycenter's place, children and tags. Nothing moved is re-checked against the survivor's size. */
async function deleteBody(id: number): Promise<void> {
    await prisma.$transaction(async (tx) => {
        await lockPlaceOf(tx, id);
        const body = await tx.mapBody.findUniqueOrThrow({ where: { id }, select: { parentId: true, placeId: true } });
        if (body.parentId === null) throw new GalaxyInputError("A system keeps its primary: delete the system instead");
        const stemBefore = await stemOf(tx, body.placeId);
        await tx.mapBody.delete({ where: { id } });
        const group = await tx.mapBody.findUnique({ where: { id: body.parentId }, include: { children: { select: { id: true, kind: true, type: true } } } });
        if (group?.kind !== "BARYCENTER" || componentCount(group.type, group.children) !== 1) return;
        const survivor = group.children.find((c) => componentCount(group.type, [c]) === 1)!;
        await tx.mapBody.updateMany({ where: { parentId: group.id, id: { not: survivor.id } }, data: { parentId: survivor.id } });
        // An episode tagged on both the group and the survivor would show twice
        const kept = await tx.travelogueTag.findMany({ where: { bodyId: survivor.id }, select: { episodeSlug: true } });
        await tx.travelogueTag.deleteMany({ where: { bodyId: group.id, episodeSlug: { in: kept.map((tag) => tag.episodeSlug) } } });
        await tx.travelogueTag.updateMany({ where: { bodyId: group.id }, data: { bodyId: survivor.id } });
        await tx.mapBody.update({
            where: { id: survivor.id },
            data: { parentId: group.parentId, orbit: group.orbit, ...(survivor.kind === "PLANET" && { ordinal: group.ordinal }) },
        });
        await tx.mapBody.delete({ where: { id: group.id } });
        await checkStemChange(tx, body.placeId, stemBefore);
    });
}

/** Null if there is no such episode. */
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
        // So concurrent taps can't both pass the duplicate check
        await lockPlace(tx, placeId);
        if (await tx.travelogueTag.findFirst({ where, select: { id: true } })) throw new GalaxyConflictError("That episode is already tagged here");
        return await tx.travelogueTag.create({ data: { ...where, creatorId } });
    });
    return (await travelogueOf(placeId)).find((row) => row.id === tag.id)!;
}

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
    groupBody,
    deleteBody,
    createTravelogueTag,
    getTravelogueTag,
    deleteTravelogueTag,
};
