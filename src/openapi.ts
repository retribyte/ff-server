const spec = {
    openapi: "3.0.3",
    info: {
        title: "Final Frontier API",
        version: "1.0.0",
        description: "REST API for the Final Frontier lore archive and campaign reader.",
    },
    servers: [{ url: "/api" }],
    components: {
        securitySchemes: {
            bearerAuth: {
                type: "http",
                scheme: "bearer",
                bearerFormat: "JWT",
            },
        },
        schemas: {
            UserRole: { type: "string", enum: ["USER", "ADMIN"] },
            MessageType: {
                type: "string",
                enum: ["BOT_RESPONSE", "COMMAND", "QUOTE", "ACTION", "EMBED", "OTHER"],
            },
            ItemType: {
                type: "string",
                enum: ["WEAPON", "EQUIPMENT", "ARTIFACT", "OTHER"],
            },
            EightBallAnswerType: {
                type: "string",
                enum: ["YES", "NO", "MAYBE"],
            },
            User: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    username: { type: "string" },
                    email: { type: "string", nullable: true },
                    role: { $ref: "#/components/schemas/UserRole" },
                    icon: { type: "string", nullable: true, description: "Avatar image URL, resolved from iconBooruId" },
                    iconBooruId: { type: "integer", nullable: true, description: "booru.vortox.space post the avatar comes from" },
                    color: { type: "string", nullable: true, description: "Dark-mode hex color for characterless messages (e.g. the Vortox bot)" },
                    bio: { type: "string", nullable: true },
                    wikiUser: { type: "string", nullable: true },
                    passwordChangedAt: { type: "string", format: "date-time", nullable: true },
                    mustChangePassword: { type: "boolean", description: "Writes other than PUT /user/password are refused until the user changes their password" },
                    loginDisabled: { type: "boolean" },
                    createdAt: { type: "string", format: "date-time" },
                    updatedAt: { type: "string", format: "date-time" },
                },
            },
            PublicUser: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    username: { type: "string" },
                    role: { $ref: "#/components/schemas/UserRole" },
                    icon: { type: "string", nullable: true },
                    iconBooruId: { type: "integer", nullable: true },
                    bio: { type: "string", nullable: true },
                    wikiUser: { type: "string", nullable: true },
                    createdAt: { type: "string", format: "date-time" },
                    characters: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                id: { type: "integer" },
                                name: { type: "string" },
                                slug: { type: "string" },
                                image: { type: "string", nullable: true },
                                color: { type: "string", nullable: true },
                            },
                        },
                    },
                    stories: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                id: { type: "integer" },
                                slug: { type: "string" },
                                title: { type: "string" },
                                publishedDate: { type: "string", format: "date-time", nullable: true },
                            },
                        },
                    },
                    _count: {
                        type: "object",
                        properties: { messages: { type: "integer" }, commentaries: { type: "integer" } },
                    },
                },
            },
            Character: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    name: { type: "string" },
                    image: { type: "string", nullable: true },
                    color: { type: "string", nullable: true, description: "Dark-mode display color, #rrggbb" },
                    colorLight: {
                        type: "string",
                        nullable: true,
                        description: "Light-mode display color, #rrggbb; null = the site derives one from `color`",
                    },
                    blurb: { type: "string", nullable: true },
                    creatorId: { type: "integer" },
                    slug: { type: "string" },
                },
            },
            WikiSpecies: {
                type: "object",
                description: "A species as cached from the wiki's `species` Bucket. The wiki owns species lore; this API only serves the cache.",
                properties: {
                    slug: { type: "string" },
                    name: { type: "string", description: "The wiki page name" },
                    fetchedAt: { type: "string", format: "date-time", description: "When the row was last read from the wiki" },
                    data: {
                        type: "object",
                        additionalProperties: true,
                        description: "Every field the wiki's species schema has (diet, homeworld, class, ...); repeated fields are arrays",
                    },
                },
            },
            Season: {
                type: "object",
                properties: {
                    title: { type: "string" },
                    episodes: { type: "array", items: { $ref: "#/components/schemas/Episode" } },
                    slug: { type: "string" },
                    kind: { type: "string", enum: ["MAINLINE", "SIDE", "PLANNED"] },
                },
            },
            Episode: {
                type: "object",
                properties: {
                    title: { type: "string" },
                    seasonTitle: { type: "string" },
                    episode_no: { type: "integer" },
                    summary: { type: "string", nullable: true },
                    playedDate: { type: "string", format: "date-time", nullable: true },
                    slug: { type: "string" },
                    reconstructed: { type: "boolean", description: "Rewritten from memory, not recovered from logs" },
                },
            },
            Message: {
                type: "object",
                properties: {
                    episodeTitle: { type: "string" },
                    messageNo: { type: "integer" },
                    playerId: { type: "integer" },
                    characterId: { type: "integer", nullable: true },
                    personaId: {
                        type: "integer",
                        nullable: true,
                        description: "If set, the persona must belong to characterId; an NPC persona (characterId null) goes only on a line with no character. A QUOTE needs characterId or personaId (FR-MSG-4).",
                    },
                    persona: {
                        type: "object",
                        nullable: true,
                        description: "Included on reads: the era-correct presentation this message is attributed under (e.g. 'as Fungus', or just a different image/color). Nullable fields included so the site can build its lookup table without a second fetch.",
                        properties: {
                            id: { type: "integer" },
                            name: { type: "string", nullable: true },
                            image: { type: "string", nullable: true },
                            color: { type: "string", nullable: true },
                        },
                    },
                    timestamp: { type: "string", format: "date-time", nullable: true },
                    type: { $ref: "#/components/schemas/MessageType" },
                    text: { type: "string" },
                },
            },
            Persona: {
                type: "object",
                description: "A way a character is presented for some stretch of the archive: a different name, a different look, or both (FR-CHAR-3/9), e.g. Vec appears as 'Fungus' in FF4 episodes 2-10. Attached per message via Message.personaId — the only presentation mechanism. Named-persona slugs are permanent once created. A persona with characterId null is an NPC voice ('Enemy A', 'Receptionist'): always named, no slug or page, unique by case-insensitive name, admin-managed.",
                properties: {
                    id: { type: "integer" },
                    name: { type: "string", nullable: true, description: "null = no name opinion, canonical character name shows" },
                    label: { type: "string", nullable: true, description: "Admin-facing handle (\"fungus era\", \"battle-scarred\"); never rendered in transcripts. Required when name is null." },
                    slug: { type: "string", nullable: true, description: "null for name-less personas (no URL identity)" },
                    image: { type: "string", nullable: true, description: "Era avatar; falls back to character.image" },
                    color: { type: "string", nullable: true, description: "Era theme color; falls back to character.color" },
                    characterId: { type: "integer", nullable: true, description: "null = NPC persona (no character behind it)" },
                },
            },
            SpeakerScope: {
                type: "object",
                description: "Narrows a speaker operation to part of a character's lines. Omit (or leave both empty) for all of them; only a full move deletes the source character.",
                properties: {
                    seasons: { type: "array", items: { type: "string" }, description: "Season slugs, e.g. [\"ff4\"]: messages in those seasons' episodes plus story lines in stories filed under them" },
                    messages: { type: "array", items: { type: "string" }, description: "'<episode_slug>#<messageNo>' refs; each must currently be voiced by the source character (else 409)" },
                },
            },
            StoryLineType: {
                type: "string",
                enum: ["NARRATION", "DIALOGUE", "ACTION", "TRANSCRIPT", "BREAK", "HEADING", "IMAGE"],
            },
            StoryFormat: {
                type: "string",
                enum: ["SCRIPT", "PROSE"],
                description: "Dialogue presentation: SCRIPT (whole-paragraph) or PROSE (novel-style, dialogue inline in narration)",
            },
            StorySegment: {
                type: "object",
                description:
                    "A sub-paragraph span; texts concatenate verbatim to the line's text. A span may carry a voice (dialogue) and/or inline styling (italic/bold). " +
                    "A voice follows the message rule: characterId alone, characterId + one of its personaIds, or an NPC personaId alone. " +
                    "When writing, `speaker` names an NPC persona instead (found or created), and `npc: true` with no name marks an unnamed NPC voice, " +
                    "which a draft may carry but an import refuses.",
                properties: {
                    text: { type: "string" },
                    characterId: { type: "integer", nullable: true },
                    personaId: { type: "integer", nullable: true, description: "One of characterId's personas, or an NPC persona alone" },
                    persona: { $ref: "#/components/schemas/PersonaSummary", readOnly: true },
                    speaker: {
                        type: "string",
                        nullable: true,
                        writeOnly: true,
                        description: "An NPC persona by name (found or created). Responses carry the voice as personaId + persona",
                    },
                    npc: { type: "boolean", writeOnly: true, description: "An NPC voice (unnamed without speaker)" },
                    italic: { type: "boolean" },
                    bold: { type: "boolean" },
                },
                required: ["text"],
            },
            PersonaSummary: {
                type: "object",
                description: "The persona voicing a story line or segment: what the reader shows (persona ?? character for name, image, color)",
                properties: {
                    id: { type: "integer" },
                    name: { type: "string", nullable: true },
                    image: { type: "string", nullable: true },
                    color: { type: "string", nullable: true },
                    characterId: { type: "integer", nullable: true, description: "null for an NPC persona" },
                    slug: { type: "string", nullable: true },
                },
            },
            Story: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    slug: { type: "string" },
                    title: { type: "string" },
                    blurb: { type: "string", nullable: true },
                    authors: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: { id: { type: "integer" }, username: { type: "string" }, icon: { type: "string", nullable: true } },
                        },
                    },
                    authorIds: { type: "array", items: { type: "integer" }, writeOnly: true, description: "Replaces the author list on update" },
                    publishedDate: { type: "string", format: "date-time", nullable: true },
                    themeColor: { type: "string", nullable: true },
                    themeColor2: { type: "string", nullable: true },
                    format: { $ref: "#/components/schemas/StoryFormat" },
                    canon: {
                        type: "boolean",
                        description: "false for a story outside the universe's continuity (a joke, a what-if). Defaults to true",
                    },
                    seasonTitle: { type: "string", nullable: true },
                    season: {
                        type: "object",
                        nullable: true,
                        properties: {
                            title: { type: "string" },
                            slug: { type: "string" },
                            kind: { type: "string", enum: ["MAINLINE", "SIDE", "PLANNED"] },
                        },
                    },
                    wordCount: {
                        type: "integer",
                        readOnly: true,
                        description: "Words in the story's prose (every line but breaks and pictures). GET /stories and GET /stories/{slug} only",
                    },
                    chapters: { type: "array", items: { $ref: "#/components/schemas/StoryChapter" } },
                },
            },
            StoryChapter: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    storyId: { type: "integer" },
                    chapter_no: { type: "integer" },
                    title: { type: "string", nullable: true },
                    wordCount: { type: "integer", readOnly: true, description: "As Story.wordCount, for this chapter" },
                },
            },
            StoryLine: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    chapterId: { type: "integer" },
                    line_no: { type: "integer" },
                    type: { $ref: "#/components/schemas/StoryLineType" },
                    text: { type: "string" },
                    characterId: { type: "integer", nullable: true },
                    personaId: {
                        type: "integer",
                        nullable: true,
                        description: "The voice follows the message rule: characterId alone, characterId + one of its personas, or an NPC persona alone",
                    },
                    persona: { $ref: "#/components/schemas/PersonaSummary", readOnly: true },
                    speaker: {
                        type: "string",
                        nullable: true,
                        writeOnly: true,
                        description: "An NPC persona by name (found or created). Responses carry the voice as personaId + persona",
                    },
                    npcVoice: {
                        type: "boolean",
                        writeOnly: true,
                        description: "DIALOGUE: an NPC voice, unnamed without speaker (a draft only; an import refuses it)",
                    },
                    segments: {
                        type: "array",
                        nullable: true,
                        description: "Sub-paragraph dialogue spans (NARRATION lines only); concatenation equals text",
                        items: { $ref: "#/components/schemas/StorySegment" },
                    },
                    booruId: {
                        type: "integer",
                        nullable: true,
                        description: "IMAGE only (required there): the booru.vortox.space post holding the picture; text is its alt text",
                    },
                    imageUrl: {
                        type: "string",
                        nullable: true,
                        readOnly: true,
                        description: "IMAGE only: the post's file URL, resolved from the booru at import (502 if it can't be reached)",
                    },
                },
            },
            Item: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    name: { type: "string" },
                    itemType: { $ref: "#/components/schemas/ItemType" },
                    description: { type: "string" },
                    image: { type: "string", nullable: true },
                    creatorId: { type: "integer" },
                    slug: { type: "string" },
                    createdAt: { type: "string", format: "date-time" },
                    updatedAt: { type: "string", format: "date-time" },
                },
            },
            EightBallAnswer: {
                type: "object",
                properties: {
                    id: { type: "integer" },
                    type: { $ref: "#/components/schemas/EightBallAnswerType" },
                    text: { type: "string" },
                },
            },
            SearchResults: {
                type: "object",
                description: "Grouped by category — scores aren't comparable across categories, so results aren't merged into one ranked list.",
                properties: {
                    characters: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                id: { type: "integer" },
                                name: { type: "string" },
                                slug: { type: "string" },
                                image: { type: "string", nullable: true },
                            },
                        },
                    },
                    items: {
                        type: "array",
                        items: {
                            type: "object",
                            properties: {
                                id: { type: "integer" },
                                name: { type: "string" },
                                slug: { type: "string" },
                                image: { type: "string", nullable: true },
                            },
                        },
                    },
                    messages: {
                        type: "array",
                        description: "Full-text (stemmed keyword) matches on Message.text.",
                        items: {
                            type: "object",
                            properties: {
                                episodeTitle: { type: "string" },
                                messageNo: { type: "integer" },
                                text: { type: "string" },
                            },
                        },
                    },
                    storyLines: {
                        type: "array",
                        description: "Full-text (stemmed keyword) matches on StoryLine.text.",
                        items: {
                            type: "object",
                            properties: {
                                storySlug: { type: "string" },
                                chapterNo: { type: "integer" },
                                lineNo: { type: "integer" },
                                text: { type: "string" },
                            },
                        },
                    },
                    commentaries: {
                        type: "array",
                        description:
                            "Full-text matches on commentary notes, lowest priority: only the slots (limit per category, four categories) that all other matches leave free.",
                        items: {
                            type: "object",
                            properties: {
                                id: { type: "integer" },
                                content: { type: "string", description: "Sanitized HTML" },
                                author: { type: "string" },
                                episodeTitle: { type: "string" },
                                episodeNo: { type: "integer" },
                                episodeSlug: { type: "string", nullable: true },
                                seasonTitle: { type: "string" },
                                messageNo: { type: "integer" },
                            },
                        },
                    },
                },
            },
        },
    },
    paths: {
        "/version": {
            get: {
                tags: ["Meta"],
                summary: "The running API's version (from git tags; see docs/versioning.md)",
                security: [], // public — no token needed
                responses: {
                    "200": { description: "{ status, data: { version: \"1.1.14\", commit: \"3fa9c2e\" } }" },
                },
            },
        },
        "/register": {
            get: {
                tags: ["Auth"],
                summary: "Whether self-registration is open (REGISTRATION_OPEN=true)",
                security: [], // public — no token needed
                responses: {
                    "200": { description: "{ open: boolean }" },
                },
            },
            post: {
                tags: ["Auth"],
                summary: "Register a new user (only while REGISTRATION_OPEN=true)",
                security: [], // public — no token needed
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["username", "email", "password"],
                                properties: {
                                    username: { type: "string" },
                                    email: { type: "string" },
                                    password: { type: "string" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "User created" },
                    "400": { description: "Validation error or username taken" },
                    "403": { description: "Registration is closed" },
                },
            },
        },
        "/login": {
            post: {
                tags: ["Auth"],
                summary: "Log in and receive a JWT",
                security: [], // public — no token needed
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["username", "password"],
                                properties: {
                                    username: { type: "string" },
                                    password: { type: "string" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "JWT token returned" },
                    "400": { description: "Invalid credentials" },
                    "403": { description: "Account can't log in (system or disabled account)" },
                },
            },
        },
        "/user": {
            get: {
                tags: ["Auth"],
                summary: "Get the authenticated user's profile",
                description: "Read fresh from the database on every call. Still allowed while a password change is pending.",
                security: [{ bearerAuth: [] }],
                responses: {
                    "200": {
                        description: "User profile",
                        content: { "application/json": { schema: { $ref: "#/components/schemas/User" } } },
                    },
                    "401": { description: "Unauthorized" },
                },
            },
            put: {
                tags: ["Auth"],
                summary: "Update the authenticated user's profile",
                description: "Usernames can't be changed (they key the archive import). Omitted fields are left as they are; null clears a field. Setting iconBooruId looks the post up on the booru and stores its image URL as icon.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    bio: { type: "string", nullable: true, maxLength: 2000 },
                                    wikiUser: { type: "string", nullable: true, maxLength: 100 },
                                    iconBooruId: { type: "integer", nullable: true },
                                    color: { type: "string", nullable: true, pattern: "^#[0-9a-fA-F]{6}$" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Updated profile" },
                    "400": { description: "Validation error, or no such booru post / not an image" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Password change required first" },
                    "502": { description: "The booru couldn't be reached" },
                },
            },
        },
        "/user/password": {
            put: {
                tags: ["Auth"],
                summary: "Change the authenticated user's password",
                description: "Invalidates every token issued before the change and clears mustChangePassword; returns a fresh token. Minimum length is PASSWORD_MIN_LENGTH (default 8); at most 72 bytes.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["currentPassword", "newPassword"],
                                properties: {
                                    currentPassword: { type: "string" },
                                    newPassword: { type: "string" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Password changed; data.token is the new access token" },
                    "400": { description: "Wrong current password, or new password breaks the rules" },
                    "401": { description: "Unauthorized" },
                },
            },
        },
        "/avatars/{file}": {
            get: {
                tags: ["Characters", "Personas"],
                summary: "An uploaded avatar PNG (public)",
                description: "Content-addressed, so responses are immutable. To upload, send a `data:image/png;base64,...` value as `image` when creating or updating a character or persona (with that route's permissions): at most 14x14 pixels and 16 KB. The record then stores this path.",
                security: [],
                parameters: [{ name: "file", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{64}\\.png$" } }],
                responses: {
                    "200": { description: "The PNG", content: { "image/png": { schema: { type: "string", format: "binary" } } } },
                    "404": { description: "No such avatar" },
                },
            },
        },
        "/booru/image": {
            get: {
                tags: ["Auth"],
                summary: "Proxy an image from the booru (public)",
                description: "Fetches a booru.vortox.space /_images/ or /_thumbs/ URL server-side (past the booru's Cloudflare challenge) so browsers get it same-origin. Any other URL is refused. Cached; responses are immutable.",
                security: [],
                parameters: [{ name: "url", in: "query", required: true, schema: { type: "string", format: "uri" } }],
                responses: {
                    "200": { description: "The image bytes", content: { "image/*": { schema: { type: "string", format: "binary" } } } },
                    "400": { description: "Missing url" },
                    "404": { description: "Not a booru image URL, or no such image" },
                    "502": { description: "The booru couldn't be reached" },
                },
            },
        },
        "/booru/{id}": {
            get: {
                tags: ["Auth"],
                summary: "Look up a booru post's image URLs (avatar preview)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "200": { description: "{ id, imageUrl, previewUrl }" },
                    "400": { description: "Invalid ID, or the post isn't an image" },
                    "401": { description: "Unauthorized" },
                    "404": { description: "No such post" },
                    "502": { description: "The booru couldn't be reached" },
                },
            },
        },
        "/users": {
            get: {
                tags: ["Auth"],
                summary: "List all users (full accounts for admins; {id, username, icon} for other members)",
                description: "For admins each account also carries `inactive` (as on the public profile) and `_count` of its characters, messages, stories and commentaries.",
                security: [{ bearerAuth: [] }],
                responses: {
                    "200": { description: "Array of users" },
                    "401": { description: "Unauthorized" },
                },
            },
        },
        "/users/{id}": {
            get: {
                tags: ["Auth"],
                summary: "Get a user's public profile by ID or username (public)",
                description: "`inactive` is true for a player who is still on the seeded or admin-reset password (they have never signed in as themselves).",
                security: [], // public — no token needed
                parameters: [{ name: "id", in: "path", required: true, description: "Numeric id, or username", schema: { type: "string" } }],
                responses: {
                    "200": {
                        description: "Public profile with the user's characters and stories",
                        content: { "application/json": { schema: { $ref: "#/components/schemas/PublicUser" } } },
                    },
                    "404": { description: "User not found" },
                },
            },
        },
        "/users/{id}/commentaries": {
            get: {
                tags: ["Commentary"],
                summary: "Every commentary note a user wrote, newest first (public)",
                description: "Each note includes `message` (its line: messageNo, type, text, character, persona name, player) with the line's `episode` (title, slug, episode_no, seasonTitle, reconstructed).",
                security: [],
                parameters: [{ name: "id", in: "path", required: true, description: "Numeric id, or username", schema: { type: "string" } }],
                responses: {
                    "200": { description: "The user's notes" },
                    "404": { description: "User not found" },
                },
            },
        },
        "/users/{id}/role": {
            put: {
                tags: ["Auth"],
                summary: "Change a user's role (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["role"],
                                properties: { role: { $ref: "#/components/schemas/UserRole" } },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Updated user" },
                    "400": { description: "Invalid role" },
                    "403": { description: "Forbidden — not an admin" },
                },
            },
        },
        "/users/{id}/password-reset": {
            post: {
                tags: ["Auth"],
                summary: "Reset a player's password to the default (admin only)",
                description:
                    "Sets the account back to its default password (username lowercased, whitespace removed, plus \"123\"), " +
                    "requires a password change at next login and signs out every existing session. " +
                    "Refuses admin and system accounts.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "200": { description: "Reset: { id, username, mustChangePassword }" },
                    "400": { description: "Admin or system account, or invalid id" },
                    "403": { description: "Forbidden — not an admin" },
                    "404": { description: "User not found" },
                },
            },
        },
        "/characters": {
            get: {
                tags: ["Characters"],
                summary: "List all characters",
                security: [], // public — no token needed
                parameters: [
                    { name: "search", in: "query", schema: { type: "string" }, description: "Search by name" },
                    { name: "ownerId", in: "query", schema: { type: "integer" } },
                    { name: "season", in: "query", schema: { type: "string" } },
                    { name: "lite", in: "query", schema: { type: "boolean" }, description: "\"true\" returns only id, name, slug, image, color and colorLight per character, without stats or seasons: for pickers" },
                ],
                responses: {
                    "200": {
                        description:
                            "Array of characters, each with `seasons` (titles of the seasons it has messages in), " +
                            "`quoteCount` (what GET /characters/{id}/quotes lists: QUOTE messages plus story lines it speaks), " +
                            "`quoteWordCount` (words across those quotes; a segmented story paragraph counts only the character's own spans) and " +
                            "`appearances`: its first appearance in each campaign, `{season, episodeNo, messageNo}`, " +
                            "where episodeNo/messageNo are null for a story-only appearance and season is null for a story outside any campaign",
                    },
                },
            },
            post: {
                tags: ["Characters"],
                summary: "Create a character",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["name"],
                                properties: {
                                    name: { type: "string" },
                                    image: { type: "string" },
                                    color: { type: "string", description: "Dark-mode display color, #rrggbb" },
                                    colorLight: { type: "string", nullable: true, description: "Light-mode color, #rrggbb; null or omitted = derived from color" },
                                    blurb: { type: "string" },
                                    slug: {
                                        type: "string",
                                        pattern: "^[a-z0-9]+(_[a-z0-9]+)*$",
                                        description: "Defaults to a slugified name",
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "Character created" },
                    "400": { description: "Validation error" },
                    "401": { description: "Unauthorized" },
                },
            },
        },
        "/characters/{id}": {
            get: {
                tags: ["Characters"],
                summary: "Get a character by id, or by slug when the param isn't a bare integer",
                security: [], // public — no token needed
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" }, description: "Numeric id or slug" }],
                responses: { "200": { description: "Character" }, "404": { description: "Not found" } },
            },
            put: {
                tags: ["Characters"],
                summary: "Update a character (owner or admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: {
                    content: { "application/json": { schema: { $ref: "#/components/schemas/Character" } } },
                },
                responses: {
                    "200": { description: "Updated character" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Not found" },
                },
            },
            delete: {
                tags: ["Characters"],
                summary: "Delete a character (owner or admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "204": { description: "Deleted" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Not found" },
                    "409": { description: "The character speaks in the archive (a message, story line or in-paragraph story segment), so it can't be deleted" },
                },
            },
        },
        "/characters/{id}/quotes": {
            get: {
                tags: ["Characters", "Messages", "Stories"],
                summary: "Get quotes attributed to a character: transcript QUOTE messages and story-embedded dialogue",
                security: [], // public — no token needed
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "200": {
                        description: "{ messages: Message[], storyQuotes: StoryLine[] } — two arrays, no shared sort key between sources. Each story quote also carries storySlug, storyTitle, storySeason (its season title, or null) and chapterNo",
                    },
                },
            },
        },
        "/characters/{id}/appearances": {
            get: {
                tags: ["Characters", "Seasons"],
                summary: "A character's campaign appearances and most frequent co-stars",
                security: [], // public — no token needed
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "200": {
                        description:
                            "{ campaigns: [{season, slug, kind, episodes, seasonEpisodes, messages, first, last}], " +
                            "costars: [{id, name, slug, image, color, colorLight, episodes, stories}] }. " +
                            "campaigns counts every message type the character speaks in; first/last are " +
                            "{title, slug, episodeNo, messageNo, reconstructed}, archived episodes before reconstructed ones. " +
                            "costars are the (up to 6) characters sharing the most episodes plus stories with it, most first",
                    },
                    "400": { description: "id isn't an integer" },
                },
            },
        },
        "/seasons/{season}/cast": {
            get: {
                tags: ["Seasons", "Characters"],
                summary: "A campaign's player characters, and the ones that led each episode",
                description:
                    "Found from the transcripts: in each episode, every player's most active character (QUOTE + ACTION " +
                    "messages); plus characters admins added (PUT /characters/{id}/main-in). In a campaign with a GM, the NPC " +
                    "the GM voiced most in an episode counts too.",
                security: [], // public — no token needed
                parameters: [{ name: "season", in: "path", required: true, schema: { type: "string" }, description: "Season title or slug" }],
                responses: {
                    "200": {
                        description:
                            "{ season, characters: [{id, name, slug, image, color, messageCount, topEpisodes, manual}] (most messages first), " +
                            "byEpisode: { [episode title]: character ids, most messages first } }",
                    },
                    "404": { description: "Unknown season" },
                },
            },
        },
        "/characters/{id}/main-in": {
            put: {
                tags: ["Characters", "Seasons"],
                summary: "Add a character to campaigns' casts by hand (admin)",
                description:
                    "Replaces the list; [] clears it. These are added to the campaign's cast (GET /seasons/{season}/cast) " +
                    "on top of the characters found from its transcripts; for a story-only campaign they're the whole cast. " +
                    "Character reads carry `mainIn`.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["seasons"],
                                properties: { seasons: { type: "array", items: { type: "string" }, description: "Season titles or slugs" } },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "The character, with mainIn: [{title, slug}]" },
                    "400": { description: "seasons isn't an array of strings, or names an unknown season" },
                    "403": { description: "Not an admin" },
                    "404": { description: "Not found" },
                },
            },
        },
        "/characters/{id}/personas": {
            get: {
                tags: ["Characters", "Personas"],
                summary: "List a character's personas",
                security: [], // public — no token needed
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "200": { description: "Array of personas" } },
            },
            post: {
                tags: ["Characters", "Personas"],
                summary: "Add a persona to a character (owner or admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                description: "At least one of name/image/color is required; label is required when name is omitted",
                                properties: {
                                    name: { type: "string", description: "Omit for a look-only persona (image/color change with no name change)" },
                                    label: { type: "string", description: "Admin-facing handle; required when name is omitted" },
                                    slug: {
                                        type: "string",
                                        pattern: "^[a-z0-9]+(_[a-z0-9]+)*$",
                                        description: "Defaults to `<character_slug>_<name_slug>`; permanent once set. Ignored (no slug is created) when name is omitted.",
                                    },
                                    image: { type: "string" },
                                    color: { type: "string" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "Persona created" },
                    "400": { description: "Validation error (no name/image/color set, missing label for a name-less persona, duplicate slug/name, character not found)" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Character not found" },
                },
            },
        },
        "/personas": {
            get: {
                tags: ["Personas"],
                summary: "Full persona index, optionally filtered by name — no pagination. Intended for bulk speaker-name matching (e.g. the transcript importer) without N+1-ing over /characters/:id/personas. Includes NPC personas (characterId null).",
                security: [], // public — no token needed
                parameters: [
                    { name: "search", in: "query", schema: { type: "string" }, description: "Search by persona name" },
                    { name: "npc", in: "query", schema: { type: "string", enum: ["true", "false"] }, description: "true: only NPC personas, sorted by name, each with messageCount and storyQuoteCount; false: only character personas" },
                ],
                responses: { "200": { description: "Array of every persona" } },
            },
            post: {
                tags: ["Personas"],
                summary: "Find or create an NPC persona by case-insensitive name (admin only)",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["name"],
                                properties: { name: { type: "string" }, image: { type: "string" }, color: { type: "string" } },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "An NPC persona with that name already existed; returned unchanged" },
                    "201": { description: "NPC persona created" },
                    "400": { description: "Validation error" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Forbidden" },
                },
            },
        },
        "/personas/{id}": {
            put: {
                tags: ["Personas"],
                summary: "Update a persona (owner of the parent character, or admin; NPC personas are admin-only, keep a name and take no slug)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: {
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    name: { type: "string", nullable: true },
                                    label: { type: "string", nullable: true },
                                    slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$" },
                                    image: { type: "string", nullable: true },
                                    color: { type: "string", nullable: true },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Updated persona" },
                    "400": { description: "Validation error (no name/image/color set, missing label for a name-less persona, duplicate slug/name)" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Not found" },
                },
            },
            delete: {
                tags: ["Personas"],
                summary: "Delete a persona (owner of the parent character, or admin; NPC personas are admin-only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "204": { description: "Deleted" },
                    "409": { description: "Cannot delete: messages, story lines or story segments still use this persona" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Not found" },
                },
            },
        },
        "/admin/speakers/demote": {
            post: {
                tags: ["Speakers"],
                summary: "Turn a character into an NPC voice (admin only)",
                description: "Moves the character's lines to the NPC persona of the same name (found or created) or to intoPersonaId: messages get characterId null + that persona; story lines and in-paragraph segments the same. A full (unscoped) move then deletes the character. One transaction.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["characterId"],
                                properties: {
                                    characterId: { type: "integer" },
                                    intoPersonaId: { type: "integer", description: "An existing NPC persona to fold into" },
                                    scope: { $ref: "#/components/schemas/SpeakerScope" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "{persona, personaCreated, messages, storyLines, storySegmentLines, deletedCharacter}" },
                    "400": { description: "Validation error (bad scope, unknown season, persona isn't an NPC)" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Character or persona not found" },
                    "409": { description: "A msg: ref isn't voiced by this character, or the character is still referenced after the move" },
                },
            },
        },
        "/admin/speakers/promote": {
            post: {
                tags: ["Speakers"],
                summary: "Turn an NPC voice into a character (admin only)",
                description: "Creates a character from the NPC persona (owner defaults to the player who voiced most of its lines), moves its messages to the character with no persona, and deletes the NPC persona. One transaction.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["personaId"],
                                properties: {
                                    personaId: { type: "integer" },
                                    ownerId: { type: "integer", description: "Required when the NPC has no lines" },
                                    name: { type: "string", description: "Defaults to the persona name" },
                                    slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$", description: "Defaults to slugify(name)" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "{character, messages}" },
                    "400": { description: "Validation error" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Persona or owner not found" },
                    "409": { description: "Slug already taken" },
                },
            },
        },
        "/admin/speakers/merge": {
            post: {
                tags: ["Speakers"],
                summary: "Move one character's lines onto another (admin only)",
                description: "Plain merge: the lines show the target's canonical name (personas stamped on them are cleared). asPersona: they're stamped with a persona of the target named after the source (found or created), so they keep reading as before. A full (unscoped) move then deletes the source. One transaction.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["sourceId", "targetId"],
                                properties: {
                                    sourceId: { type: "integer" },
                                    targetId: { type: "integer" },
                                    asPersona: { type: "boolean" },
                                    scope: { $ref: "#/components/schemas/SpeakerScope" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "{target, persona, personaCreated, messages, storyLines, storySegmentLines, deletedCharacter}" },
                    "400": { description: "Validation error (merge into itself, bad scope)" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Character not found" },
                    "409": { description: "A msg: ref isn't voiced by the source, or the source is still referenced after the move" },
                },
            },
        },
        "/admin/speakers/rename": {
            post: {
                tags: ["Speakers"],
                summary: "Rename a character and/or change its slug (admin only; before go-live, since slugs are permanent once public)",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["characterId"],
                                properties: {
                                    characterId: { type: "integer" },
                                    name: { type: "string" },
                                    slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Updated character" },
                    "400": { description: "Validation error" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Character not found" },
                    "409": { description: "Slug or name already taken" },
                },
            },
        },
        "/species": {
            get: {
                tags: ["Species"],
                summary: "List the species cached from the wiki",
                description: "Read-only. Served from the wiki cache, which `npm run refresh:wiki-cache` fills; species absent from the wiki are left out.",
                security: [], // public — no token needed
                parameters: [{ name: "search", in: "query", schema: { type: "string" }, description: "Matches the slug or the wiki page name" }],
                responses: {
                    "200": {
                        description: "Array of cached species",
                        content: { "application/json": { schema: { type: "array", items: { $ref: "#/components/schemas/WikiSpecies" } } } },
                    },
                },
            },
        },
        "/species/{slug}": {
            get: {
                tags: ["Species"],
                summary: "Get one cached species by slug",
                description: "Read-only, from the wiki cache. A slug that isn't cached is a 404; this never fetches from the wiki live.",
                security: [], // public — no token needed
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                responses: {
                    "200": { description: "Cached species", content: { "application/json": { schema: { $ref: "#/components/schemas/WikiSpecies" } } } },
                    "404": { description: "Not cached, or cached as absent from the wiki" },
                },
            },
        },
        "/seasons": {
            get: {
                tags: ["Seasons"],
                summary: "List all seasons",
                security: [], // public — no token needed
                parameters: [{ name: "search", in: "query", schema: { type: "string" } }],
                responses: { "200": { description: "Array of seasons with episodes" } },
            },
            post: {
                tags: ["Seasons"],
                summary: "Create a season (admin only)",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["title"],
                                properties: {
                                    title: { type: "string" },
                                    slug: {
                                        type: "string",
                                        pattern: "^[a-z0-9]+(_[a-z0-9]+)*$",
                                        description: "Defaults to a slugified title",
                                    },
                                    kind: {
                                        type: "string",
                                        enum: ["MAINLINE", "SIDE", "PLANNED"],
                                        description: "Campaign role; defaults to SIDE. Only MAINLINE seasons are on the front-page roster.",
                                    },
                                },
                            },
                        },
                    },
                },
                responses: { "201": { description: "Season created" }, "401": { description: "Unauthorized" } },
            },
        },
        "/seasons/{title}": {
            get: {
                tags: ["Seasons"],
                summary: "Get a season by title with its episodes",
                security: [], // public — no token needed
                parameters: [{ name: "title", in: "path", required: true, schema: { type: "string" } }],
                responses: { "200": { description: "Season" }, "404": { description: "Not found" } },
            },
            put: {
                tags: ["Seasons"],
                summary: "Rename a season and/or change its kind (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "title", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["title"],
                                properties: {
                                    title: { type: "string" },
                                    slug: {
                                        type: "string",
                                        pattern: "^[a-z0-9]+(_[a-z0-9]+)*$",
                                        description: "Explicit only — not re-derived from the new title",
                                    },
                                    kind: {
                                        type: "string",
                                        enum: ["MAINLINE", "SIDE", "PLANNED"],
                                        description: "Omit to leave unchanged",
                                    },
                                },
                            },
                        },
                    },
                },
                responses: { "200": { description: "Updated season" }, "403": { description: "Forbidden" } },
            },
            delete: {
                tags: ["Seasons"],
                summary: "Delete a season (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "title", in: "path", required: true, schema: { type: "string" } }],
                responses: { "204": { description: "Deleted" }, "403": { description: "Forbidden" } },
            },
        },
        "/episodes": {
            get: {
                tags: ["Episodes"],
                summary: "List all episodes",
                security: [], // public — no token needed
                parameters: [{ name: "search", in: "query", schema: { type: "string" } }],
                responses: { "200": { description: "Array of episodes" } },
            },
            post: {
                tags: ["Episodes"],
                summary: "Create an episode within a season (admin only)",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["title", "seasonTitle", "episode_no"],
                                properties: {
                                    title: { type: "string" },
                                    seasonTitle: { type: "string" },
                                    episode_no: { type: "integer" },
                                    summary: { type: "string" },
                                    playedDate: { type: "string", format: "date-time" },
                                    slug: {
                                        type: "string",
                                        pattern: "^[a-z0-9]+(_[a-z0-9]+)*$",
                                        description: "Defaults to `<slugified_title>`",
                                    },
                                    reconstructed: { type: "boolean", default: false },
                                },
                            },
                        },
                    },
                },
                responses: { "201": { description: "Episode created" }, "401": { description: "Unauthorized" } },
            },
        },
        "/episodes/import": {
            post: {
                tags: ["Episodes"],
                summary: "Retired — always 410 Gone",
                deprecated: true,
                description:
                    "Episode import is closed to the web now that the archive is seeded; re-imports go through " +
                    "archive-to-markdown/api-import.py (POST /episodes + /episodes/{episodeTitle}/messages). " +
                    "The body below is the shape it accepted while enabled.",
                security: [],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["seasonTitle", "episode", "messages"],
                                properties: {
                                    seasonTitle: { type: "string" },
                                    episode: {
                                        type: "object",
                                        required: ["title", "episode_no"],
                                        properties: {
                                            title: { type: "string" },
                                            episode_no: { type: "integer" },
                                            summary: { type: "string" },
                                            playedDate: { type: "string", format: "date-time" },
                                            slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$" },
                                        },
                                    },
                                    messages: { type: "array", items: { $ref: "#/components/schemas/Message" } },
                                },
                            },
                        },
                    },
                },
                responses: { "410": { description: "Episode import is retired" } },
            },
        },
        "/episodes/{title}": {
            get: {
                tags: ["Episodes"],
                summary: "Get an episode by title",
                security: [], // public — no token needed
                parameters: [{ name: "title", in: "path", required: true, schema: { type: "string" } }],
                responses: { "200": { description: "Episode" }, "404": { description: "Not found" } },
            },
            put: {
                tags: ["Episodes"],
                summary: "Update episode metadata (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "title", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    content: { "application/json": { schema: { $ref: "#/components/schemas/Episode" } } },
                },
                responses: { "200": { description: "Updated episode" }, "403": { description: "Forbidden" } },
            },
            delete: {
                tags: ["Episodes"],
                summary: "Delete an episode and its messages (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "title", in: "path", required: true, schema: { type: "string" } }],
                responses: { "204": { description: "Deleted" }, "403": { description: "Forbidden" } },
            },
        },
        "/episodes/{episodeTitle}/messages": {
            get: {
                tags: ["Messages"],
                summary: "Get paginated messages in an episode",
                security: [], // public — no token needed
                parameters: [
                    { name: "episodeTitle", in: "path", required: true, schema: { type: "string" } },
                    { name: "page", in: "query", schema: { type: "integer", default: 1 } },
                    { name: "limit", in: "query", schema: { type: "integer", default: 100 } },
                    { name: "search", in: "query", schema: { type: "string" }, description: "Full-text search within transcript" },
                ],
                responses: { "200": { description: "Paginated messages" } },
            },
        },
        "/episodes/{episodeTitle}/messages/{messageNo}": {
            get: {
                tags: ["Messages"],
                summary: "Get a single message by episode and sequence number",
                security: [], // public — no token needed
                parameters: [
                    { name: "episodeTitle", in: "path", required: true, schema: { type: "string" } },
                    { name: "messageNo", in: "path", required: true, schema: { type: "integer" } },
                ],
                responses: { "200": { description: "Message" }, "404": { description: "Not found" } },
            },
            put: {
                tags: ["Messages"],
                summary: "Update a message (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "episodeTitle", in: "path", required: true, schema: { type: "string" } },
                    { name: "messageNo", in: "path", required: true, schema: { type: "integer" } },
                ],
                requestBody: {
                    content: { "application/json": { schema: { $ref: "#/components/schemas/Message" } } },
                },
                responses: { "200": { description: "Updated message" }, "401": { description: "Unauthorized" } },
            },
        },
        "/episodes/{episodeTitle}/personas/apply": {
            post: {
                tags: ["Messages", "Personas"],
                summary: "Bulk-stamp personaId on every message of a character within this episode (owner of the character, or admin)",
                description: "Write-time 'set it once' bulk assignment: sets personaId on every message matching {characterId} in this episode. personaId: null clears those messages back to canonical (character-only) attribution. Exceptions afterward go through the per-message PUT.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "episodeTitle", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["characterId", "personaId"],
                                properties: {
                                    characterId: { type: "integer" },
                                    personaId: { type: "integer", nullable: true, description: "null clears every matching message back to canonical attribution" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "{ count: number } — how many messages were updated" },
                    "400": { description: "Validation error (missing/invalid characterId or personaId, persona belongs to a different character)" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Episode or character not found" },
                },
            },
        },
        "/seasons/{seasonTitle}/personas/apply": {
            post: {
                tags: ["Messages", "Personas"],
                summary: "Bulk-stamp personaId on every message of a character across every episode of this season (owner of the character, or admin)",
                description: "Same semantics as the episode variant, applied across every episode of the season.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "seasonTitle", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["characterId", "personaId"],
                                properties: {
                                    characterId: { type: "integer" },
                                    personaId: { type: "integer", nullable: true, description: "null clears every matching message back to canonical attribution" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "{ count: number } — how many messages were updated" },
                    "400": { description: "Validation error (missing/invalid characterId or personaId, persona belongs to a different character)" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Forbidden" },
                    "404": { description: "Season or character not found" },
                },
            },
        },
        "/quotes/random": {
            get: {
                tags: ["Messages"],
                summary: "Get a random QUOTE message from a character (NPC lines are left out)",
                security: [], // public — no token needed
                responses: { "200": { description: "A random quote" }, "404": { description: "No quotes found" } },
            },
        },
        "/stories": {
            get: {
                tags: ["Stories"],
                summary: "List all stories with chapter summaries",
                security: [], // public — no token needed
                parameters: [
                    { name: "search", in: "query", schema: { type: "string" }, description: "Search title and blurb" },
                    { name: "season", in: "query", schema: { type: "string" }, description: "Only stories in this season (title or slug)" },
                ],
                responses: { "200": { description: "Array of stories" } },
            },
            post: {
                tags: ["Stories"],
                summary: "Create a story (admin only)",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["slug", "title"],
                                properties: {
                                    slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$" },
                                    title: { type: "string" },
                                    blurb: { type: "string" },
                                    authorIds: { type: "array", items: { type: "integer" }, description: "User ids credited as authors" },
                                    publishedDate: { type: "string", format: "date-time" },
                                    themeColor: { type: "string" },
                                    themeColor2: { type: "string" },
                                    season: { type: "string", nullable: true, description: "Season title or slug; null clears" },
                                    format: { $ref: "#/components/schemas/StoryFormat" },
                                    canon: { type: "boolean", default: true, description: "false = outside continuity" },
                                },
                            },
                        },
                    },
                },
                responses: { "201": { description: "Story created" }, "401": { description: "Unauthorized" } },
            },
        },
        "/stories/convert": {
            post: {
                tags: ["Stories"],
                summary: "Convert a Google Docs .docx export into a story import payload (any member; writes nothing)",
                description:
                    "Without `meta`: an analysis for the color → speaker form (every ink color with samples, Title/Subtitle " +
                    "defaults, how many embedded pictures won't come across). With `meta`: the payload `{story, authors, chapters}` " +
                    "with speakers as names, ready for POST /stories/import after speaker → character matching, plus the " +
                    "markdown manuscript and converter warnings. Every color in the doc must be mapped (null = narration). Body limit 10mb.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["docx"],
                                properties: {
                                    docx: { type: "string", format: "byte", description: "The .docx file, base64" },
                                    fileName: { type: "string", description: "Fallback for the default slug" },
                                    meta: {
                                        type: "object",
                                        required: ["title", "colors"],
                                        properties: {
                                            title: { type: "string" },
                                            slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$" },
                                            format: { type: "string", enum: ["prose", "script"], default: "prose" },
                                            blurb: { type: "string" },
                                            authors: { type: "string", description: "Comma-separated usernames" },
                                            published: { type: "string", format: "date" },
                                            season: { type: "string" },
                                            themeColor: { type: "string" },
                                            themeColor2: { type: "string" },
                                            canon: { type: "boolean", description: "false writes `canon: no` into the manuscript" },
                                            colors: {
                                                type: "object",
                                                additionalProperties: { type: "string", nullable: true },
                                                description: "`#rrggbb` → speaker name, or null for narration ink",
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Analysis, or { payload, markdown, warnings }" },
                    "400": { description: "Not a usable .docx, or invalid meta" },
                    "401": { description: "Unauthorized" },
                },
            },
        },
        "/admin/jobs": {
            get: {
                tags: ["Admin"],
                summary: "The maintenance jobs, each with its latest run (admin)",
                security: [{ bearerAuth: [] }],
                responses: {
                    "200": { description: "[{name, title, description, lastRun: JobRun (no log) | null}]" },
                    "403": { description: "Not an admin" },
                },
            },
        },
        "/admin/jobs/{name}/run": {
            post: {
                tags: ["Admin"],
                summary: "Run a maintenance job (admin)",
                description: "Runs in one transaction; a dry run rolls back. A failed run is still a 200, with status FAILED.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "name", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    content: { "application/json": { schema: { type: "object", properties: { dryRun: { type: "boolean", default: false } } } } },
                },
                responses: {
                    "200": { description: "The JobRun, with its log" },
                    "403": { description: "Not an admin" },
                    "404": { description: "No such job" },
                    "409": { description: "That job is already running" },
                },
            },
        },
        "/views": {
            post: {
                tags: ["Views"],
                summary: "Count one view of an episode or story (public)",
                description:
                    "Aggregate daily counters only; nothing per user is stored. Counted as a member view when the bearer token is valid, " +
                    "otherwise as anonymous (a bad token is not an error).",
                security: [],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["kind", "slug"],
                                properties: { kind: { type: "string", enum: ["episode", "story"] }, slug: { type: "string" } },
                            },
                        },
                    },
                },
                responses: { "200": { description: "Counted" }, "400": { description: "Bad kind or slug" }, "404": { description: "No such episode or story" } },
            },
        },
        "/portrait/settings": {
            get: {
                tags: ["Portrait"],
                summary: "Portrait creator settings: races, categories, curation and the mod list (members)",
                description:
                    "`races` are in list order, as ff-site's RaceDef (empty fields left out). `mods` is every bundle folder " +
                    "on the server and every remembered switch: {id, name, enabled, present}.",
                security: [{ bearerAuth: [] }],
                responses: { "200": { description: "{ categories, races, curation: {hideItemPattern, hideItems, itemsOnlyFor, erase}, mods }" }, "401": { description: "Not signed in" } },
            },
        },
        "/portrait/bundle/mods.json": {
            get: {
                tags: ["Portrait"],
                summary: "The sprite bundle's mod index: every present, enabled mod's mod.json, in load order (members)",
                description:
                    "Not the usual envelope: the file itself, `{\"version\":2,\"mods\":[...]}`. Gzipped when the client accepts it; " +
                    "send If-None-Match to get a 304. 404 when the server has no bundle directory (PORTRAIT_BUNDLE_DIR).",
                security: [{ bearerAuth: [] }],
                responses: { "200": { description: "The index file" }, "304": { description: "Unchanged" }, "401": { description: "Not signed in" }, "404": { description: "No bundle installed" } },
            },
        },
        "/portrait/bundle/items.json": {
            get: {
                tags: ["Portrait"],
                summary: "The sprite bundle's clothing index: every present, enabled mod's items.json, in load order (members)",
                description: "Same shape and caching as mods.json.",
                security: [{ bearerAuth: [] }],
                responses: { "200": { description: "The index file" }, "304": { description: "Unchanged" }, "401": { description: "Not signed in" }, "404": { description: "No bundle installed" } },
            },
        },
        "/portrait/bundle/{mod}/sprites.pack": {
            get: {
                tags: ["Portrait"],
                summary: "One mod's sprite pack, with byte ranges (members)",
                description: "Supports `Range`. Cached for a year (clients add ?v=<build>). A disabled or absent mod is 404.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "mod", in: "path", required: true, description: "The mod's folder name (workshop id, or `vanilla`)", schema: { type: "string" } }],
                responses: { "200": { description: "The whole pack" }, "206": { description: "The requested range" }, "401": { description: "Not signed in" }, "404": { description: "No such pack" } },
            },
        },
        "/portrait/mods/{id}/upload": {
            put: {
                tags: ["Portrait"],
                summary: "Upload a mod folder for the portrait creator, one piece at a time (members)",
                description:
                    "The site extracts a mod's folder from the member's own Starbound files in their browser and sends it as one file in pieces " +
                    "(`FFPM1\\n`, a 4-byte length and mod.json, a 4-byte length and items.json, then the sprite pack). Each request carries the next " +
                    "piece as `application/octet-stream` (at most 4 MB); `offset` must be where the last piece ended (0 starts over) and `total` the " +
                    "whole size (at most 128 MB). When the last piece arrives the folder is checked and swapped in, and the mod is served from the next " +
                    "request on. An upload replaces the mod's files; it does not switch a mod an admin turned off back on.",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "id", in: "path", required: true, schema: { type: "string" }, description: "The mod's folder name: its workshop number, `vanilla`, or a slug" },
                    { name: "session", in: "query", required: true, schema: { type: "string" }, description: "16 to 64 hex characters, the same for every piece of one upload" },
                    { name: "offset", in: "query", required: true, schema: { type: "integer" } },
                    { name: "total", in: "query", required: true, schema: { type: "integer" } },
                ],
                requestBody: { required: true, content: { "application/octet-stream": { schema: { type: "string", format: "binary" } } } },
                responses: {
                    "200": { description: "`{received, done}`, and `mod` (id, name, counts) once it is installed" },
                    "400": { description: "A piece out of place, or a folder that fails the checks (the upload is dropped)" },
                    "404": { description: "No bundle directory is configured on this server" },
                },
            },
        },
        "/portraits": {
            get: {
                tags: ["Portrait"],
                summary: "My saved portraits (members)",
                description: "The signed-in member's own portraits, most recently changed first: `{id, name, race, ownerId, createdAt, updatedAt}`, without recipes or images.",
                security: [{ bearerAuth: [] }],
                responses: { "200": { description: "The list" }, "401": { description: "Not signed in" } },
            },
            post: {
                tags: ["Portrait"],
                summary: "Save a portrait (members)",
                description:
                    "Body `{name, race, recipe, image}`: `race` is the creator's race id, `recipe` the creator's recipe object (at most 32 KB), " +
                    "`image` the rendered PNG as a `data:` URL (at most 256x256 and 64 KB). A member can keep 300.",
                security: [{ bearerAuth: [] }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["name", "race", "recipe", "image"] } } } },
                responses: { "201": { description: "The saved portrait's summary" }, "400": { description: "Invalid body, or the member's limit is reached" } },
            },
        },
        "/portraits/{id}": {
            get: {
                tags: ["Portrait"],
                summary: "One saved portrait with its recipe (its owner, or an admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "200": { description: "The portrait" }, "404": { description: "No such portrait, or it is someone else's" } },
            },
            put: {
                tags: ["Portrait"],
                summary: "Change a saved portrait (its owner)",
                description: "Any of `name`, `race`, `recipe`, `image`, as in POST /portraits.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
                responses: { "200": { description: "The portrait's summary" }, "400": { description: "Invalid body" }, "403": { description: "An admin who is not its owner" }, "404": { description: "No such portrait, or it is someone else's" } },
            },
            delete: {
                tags: ["Portrait"],
                summary: "Delete a saved portrait (its owner, or an admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "204": { description: "Deleted" }, "404": { description: "No such portrait, or it is someone else's" } },
            },
        },
        "/portraits/{id}/image.png": {
            get: {
                tags: ["Portrait"],
                summary: "A saved portrait's PNG (its owner, or an admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "200": { description: "The PNG", content: { "image/png": {} } }, "404": { description: "No such portrait, or it is someone else's" } },
            },
        },
        "/galaxy/places": {
            get: {
                tags: ["Galaxy"],
                summary: "Every place on the galaxy map, with its bodies and travelogue",
                description:
                    "Systems and landmarks: `{id, kind, name, slug, x, y, z, region, category, description, creator: {id, username, icon}, bodies}`. " +
                    "`x`/`y`/`z` are klyr in the Galactic Sector Grid frame (Sagittarius A at the origin). `region` (GU, ADE, LR, RIM) is set when the " +
                    "place was put \"somewhere in\" that region, so its position is a random point in it. `name` and `slug` are null for a system " +
                    "nobody has named. `bodies` is flat: `{id, parentId, kind, name, slug, type, radiusKm, massSun, orbit, width, ordinal, builtYear, iteration, color, description}`, the primary first. " +
                    "`orbit` is AU for a planet and km for a moon or station. `travelogue` is as in GET /galaxy/places/{id}. A place or body whose slug has a wiki page carries `wiki`, that page's cached row (`page_name`, `image_url`, `intro`, `faction`, ...), else null.",
                security: [],
                responses: { "200": { description: "The list" } },
            },
            post: {
                tags: ["Galaxy"],
                summary: "Add a system or a landmark (members)",
                description:
                    "Body `{kind, name, x, y, z?, region?, category?, description?, slug?, bodies?}`. A SYSTEM sends `bodies: [primary]` with what orbits " +
                    "it nested under `children`. The primary is a STAR, or a BARYCENTER of `type` stars (the point a group of two or more stars orbits, with those stars among its children). " +
                    "A star may orbit a star (a companion) or a group of stars; a planet orbits a star or either kind of barycenter (a `planets` BARYCENTER takes a planet's slot and its " +
                    "PLANET children are the group); a moon orbits a planet or a group of planets; a station or belt orbits any of them. Only the primary has no `orbit`. Its `name` may be null " +
                    "(a planet added before its star is named). A LANDMARK needs a name and takes a `category` (landmark, station, cluster, nebula; a black hole " +
                    "is a system whose star is a black_hole). Star `type`: red_dwarf, orange, sunlike, white, blue_giant, red_giant, neutron, black_hole. Other bodies' `type`: rocky, " +
                    "ocean, gaia, forest, desert, ice, hell, gas, artificial. The slug comes from the name unless sent, and is the wiki's slug for the same thing. " +
                    "The member owns the place. A member can add 500. Names do not repeat: one already used by a place or body is refused (409). A name that is all digits gives the place no slug.",
                security: [{ bearerAuth: [] }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["kind", "x", "y"] } } } },
                responses: { "201": { description: "The place, as GET /galaxy/places/{id}" }, "400": { description: "Invalid body" }, "409": { description: "A place or body already has that name or slug" } },
            },
        },
        "/galaxy/places/{id}": {
            get: {
                tags: ["Galaxy"],
                summary: "One place by id or slug, with its bodies and travelogue",
                description:
                    "As in the list. `travelogue`: `{id, bodyId, creatorId, episodeSlug, episode: {slug, title, episode_no, reconstructed, seasonTitle, seasonSlug}}` " +
                    "for the place (`bodyId` null) and each of its bodies, in episode order. `episode` is null if that episode no longer exists.",
                security: [],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
                responses: { "200": { description: "The place" }, "404": { description: "No such place" } },
            },
            patch: {
                tags: ["Galaxy"],
                summary: "Rename, move or describe a place (its creator, or an admin)",
                description:
                    "Any of `name`, `slug`, `x`+`y`(+`z`), `region`, `category`, `description`. A stored slug stays when the name changes. A name already used by another place or body is refused (409). A system " +
                    "getting its first name gets its slug then, and its unnamed star takes the same name.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
                responses: { "200": { description: "The place" }, "400": { description: "Invalid body" }, "403": { description: "Not its creator" }, "404": { description: "No such place" }, "409": { description: "Slug taken" } },
            },
            delete: {
                tags: ["Galaxy"],
                summary: "Remove a place with its bodies and travelogue (its creator, or an admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "204": { description: "Deleted" }, "403": { description: "Not its creator" }, "404": { description: "No such place" } },
            },
        },
        "/galaxy/places/{id}/bodies": {
            post: {
                tags: ["Galaxy"],
                summary: "Add a planet, moon or station to a system (the system's creator, or an admin)",
                description:
                    "Body `{kind, name, parentId, type, radiusKm, orbit, ordinal?, builtYear?, iteration?, color?, description?, slug?}`. A station may leave out `type` (artificial) and `radiusKm`. A `STAR` may send `massSun` (mass in Suns, above 0, at most 1e11); null or left out = its type's usual mass. A `BELT` (round a star, planet or moon) sends `width` in place of `radiusKm`, both in the unit of its `orbit`. " +
                    "A planet or moon may have no name (`null`): it then goes by its designation, which the site derives (Sol-3, Sol-3a). " +
                    "`ordinal` (planets, 1 to 99) says \"this is planet N of its star\" when the planets inside its orbit are not on the map. " +
                    "`builtYear` (a GUY year) and `iteration` (1 to 99) are a station's, entered by hand; they make its designation (Sol-3.3016-02). " +
                    "A star or system name has at least two characters, and no other body may be named like a designation of its system (Sol-3, Sol-V): it is left unnamed instead. " +
                    "A BARYCENTER cannot be added here: make a group with POST /galaxy/bodies/{id}/group.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["kind", "name", "parentId"] } } } },
                responses: { "201": { description: "The body" }, "400": { description: "Invalid body, or it cannot orbit that parent" }, "403": { description: "Not the system's creator" }, "404": { description: "No such place" }, "409": { description: "Slug taken" } },
            },
        },
        "/galaxy/bodies/{id}": {
            patch: {
                tags: ["Galaxy"],
                summary: "Edit a body (its system's creator, or an admin)",
                description: "Any of `name`, `slug`, `type`, `radiusKm`, `massSun` (stars; null = the type's usual mass), `orbit`, `width` (belts), `ordinal` (planets), `builtYear` and `iteration` (stations), `color`, `description`. Its kind and parent are fixed.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
                responses: { "200": { description: "The body" }, "400": { description: "Invalid body" }, "403": { description: "Not the system's creator" }, "404": { description: "No such body" }, "409": { description: "Slug taken" } },
            },
            delete: {
                tags: ["Galaxy"],
                summary: "Remove a body and everything orbiting it (its system's creator, or an admin)",
                description:
                    "Removing one of a group of two dissolves the group: the other takes the barycenter's place (its parent, orbit and planet number), and what orbited the group, " +
                    "and any travelogue tag on it, moves to the survivor.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "204": { description: "Deleted" }, "400": { description: "It is the system's primary" }, "403": { description: "Not the system's creator" }, "404": { description: "No such body" } },
            },
        },
        "/galaxy/bodies/{id}/group": {
            post: {
                tags: ["Galaxy"],
                summary: "Make a star or planet part of a co-equal group of two (its system's creator, or an admin)",
                description:
                    "Body `{orbit, companion, circumbinary?}`. A BARYCENTER takes the body's place (its parent, orbit and planet number); the body orbits it at `orbit` " +
                    "and `companion` (a body of the same kind, with its own `orbit`) joins it, both in AU for stars and km for planets. With `circumbinary: true`, what orbited the body " +
                    "and may orbit the group (a star's planets, groups of planets, belts and stations; a planet's moons, rings and stations) moves to the barycenter. Add further members with POST /galaxy/places/{id}/bodies, the barycenter as `parentId`.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["orbit", "companion"] } } } },
                responses: { "201": { description: "The place, as GET /galaxy/places/{id}" }, "400": { description: "Invalid body, or already part of a group" }, "403": { description: "Not the system's creator" }, "404": { description: "No such body" }, "409": { description: "Slug taken" } },
            },
        },
        "/galaxy/places/{id}/travelogue": {
            post: {
                tags: ["Galaxy"],
                summary: "Tag an episode as having happened at a place or on one of its bodies (members)",
                description: "Body `{episode, bodyId?}`: the episode's slug, and a body of this place to tag the body instead.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["episode"] } } } },
                responses: { "201": { description: "The tag, as in the place's `travelogue`" }, "400": { description: "Invalid body" }, "404": { description: "No such place or episode" }, "409": { description: "Already tagged there" } },
            },
        },
        "/galaxy/travelogue/{id}": {
            delete: {
                tags: ["Galaxy"],
                summary: "Remove a travelogue tag (whoever tagged it, the place's creator, or an admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "204": { description: "Deleted" }, "403": { description: "Not yours to remove" }, "404": { description: "No such tag" } },
            },
        },
        "/admin/portrait/settings": {
            put: {
                tags: ["Admin", "Portrait"],
                summary: "Replace all portrait settings in one transaction (admin)",
                description:
                    "Body is the contents of ff-site's races.json and curation.json: `{categories, races, curation: {skipMods?, " +
                    "hideItemPattern, hideItems, itemsOnlyFor, erase}}`. `skipMods` (id -> name) switches those mods off and all others on; " +
                    "leave it out to keep the switches. Strictly validated (400). Answers the new settings.",
                security: [{ bearerAuth: [] }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
                responses: { "200": { description: "The saved settings, as GET /portrait/settings" }, "400": { description: "Invalid settings" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/portrait/races": {
            put: {
                tags: ["Admin", "Portrait"],
                summary: "Replace the portrait creator's race list (admin)",
                description: "Body `{races: [...]}`, each entry as in GET /portrait/settings; the order given is the order shown. No id twice (400).",
                security: [{ bearerAuth: [] }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object", required: ["races"], properties: { races: { type: "array", items: { type: "object" } } } } } } },
                responses: { "200": { description: "The settings as they now stand, as GET /portrait/settings" }, "400": { description: "Invalid race list" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/portrait/curation": {
            patch: {
                tags: ["Admin", "Portrait"],
                summary: "Change the portrait creator's categories, hidden items or pixel repairs (admin)",
                description:
                    "Any of `categories` (string[]), `hideItemPattern` (regex source, '' for none), `hideItems` (item ids) and " +
                    "`erase` ({\"<mod id><image path>\": [[x, y], ...]}). What is left out stays as it is.",
                security: [{ bearerAuth: [] }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
                responses: { "200": { description: "The settings as they now stand" }, "400": { description: "Invalid body" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/portrait/mods/{id}": {
            patch: {
                tags: ["Admin", "Portrait"],
                summary: "Switch a portrait mod on or off, rename it, or limit who wears its clothing (admin)",
                description:
                    "Any of `enabled` (false: the mod's sprites and items are no longer served, at once), `name`, and `itemsOnlyFor` " +
                    "(species kinds that may wear its clothing; empty for anyone). The mod must be a folder in the bundle or already have a row.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
                requestBody: { required: true, content: { "application/json": { schema: { type: "object" } } } },
                responses: { "200": { description: "The settings as they now stand" }, "400": { description: "Invalid body" }, "403": { description: "Not an admin" }, "404": { description: "No such mod" } },
            },
            delete: {
                tags: ["Admin", "Portrait"],
                summary: "Delete a portrait mod's files from the server (admin)",
                description: "Removes the mod's folder from the bundle directory (its sprites are gone until someone uploads them again) and its settings row.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
                responses: { "200": { description: "The settings as they now stand" }, "403": { description: "Not an admin" }, "404": { description: "No such mod" } },
            },
        },
        "/admin/views": {
            get: {
                tags: ["Admin", "Views"],
                summary: "Views per episode and story, most viewed first (admin)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "days", in: "query", description: "Window, in UTC days including today", schema: { type: "integer", default: 30, maximum: 365 } },
                    { name: "kind", in: "query", schema: { type: "string", enum: ["episode", "story"] } },
                    { name: "limit", in: "query", schema: { type: "integer", default: 50, maximum: 200 } },
                ],
                responses: { "200": { description: "{kind, slug, title, member, anonymous}[]" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/metrics": {
            get: {
                tags: ["Admin"],
                summary: "The admin dashboard's numbers (admin)",
                description:
                    "Views per UTC day (zero-filled) and the previous window's total, job runs by outcome, archive totals, " +
                    "and request metrics for the last 24 hours from the in-memory log buffer (requests per hour by outcome, " +
                    "p50/p95 response time, busiest routes). `traffic.coveredSince` is the oldest buffered entry.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "days", in: "query", description: "Views and jobs window, in UTC days including today", schema: { type: "integer", default: 30, minimum: 7, maximum: 90 } }],
                responses: { "200": { description: "{days, views[], previousViews, runs, archive, traffic}" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/logs": {
            get: {
                tags: ["Admin"],
                summary: "Recent log entries, newest first (admin)",
                description:
                    "From the server's in-memory buffer (last 2000 entries; a restart refills it from the last day's log file). " +
                    "Each entry is {time, level, event, reqId?, userId?, username?, ...fields}.",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "level", in: "query", description: "Minimum level", schema: { type: "string", enum: ["debug", "info", "warn", "error"] } },
                    { name: "event", in: "query", description: "Event name or prefix, e.g. auth", schema: { type: "string" } },
                    { name: "user", in: "query", description: "Username or user id", schema: { type: "string" } },
                    { name: "q", in: "query", description: "Case-insensitive text search over the whole entry", schema: { type: "string" } },
                    { name: "since", in: "query", schema: { type: "string", format: "date-time" } },
                    { name: "limit", in: "query", schema: { type: "integer", default: 200, maximum: 2000 } },
                ],
                responses: { "200": { description: "LogEntry[]" }, "400": { description: "Bad since" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/job-runs": {
            get: {
                tags: ["Admin"],
                summary: "Recent job runs, newest first, without logs (admin)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "job", in: "query", schema: { type: "string" } },
                    { name: "limit", in: "query", schema: { type: "integer", default: 25, maximum: 100 } },
                    { name: "before", in: "query", schema: { type: "integer" }, description: "A run id: page back to the runs older than it" },
                ],
                responses: { "200": { description: "JobRun[]" }, "403": { description: "Not an admin" } },
            },
        },
        "/admin/job-runs/{id}": {
            get: {
                tags: ["Admin"],
                summary: "One job run with its log (admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "200": { description: "JobRun" }, "403": { description: "Not an admin" }, "404": { description: "Not found" } },
            },
        },
        "/admin/episode-import/preview": {
            post: {
                tags: ["Admin", "Episodes"],
                summary: "What an episode import would do; writes nothing (admin)",
                description:
                    "Body: {episodes: [md-to-api.py episode JSON]}. Speakers resolve as api-import.py does. Returns, per episode, " +
                    "whether it's new, an update of the episode with that season and number (with how its messages and commentary " +
                    "notes change) or unchanged, and its conflicts (title or slug taken by another episode, duplicated in the batch), " +
                    "plus the players with " +
                    "no account, the NPC voices and personas it would create, and case-insensitive character matches.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: { type: "object", required: ["episodes"], properties: { episodes: { type: "array", items: { type: "object" } } } },
                        },
                    },
                },
                responses: {
                    "200": { description: "{episodes: [{title, seasonTitle, episodeNo, reconstructed, messages, newSeason, action: new|update|unchanged, changes: {unchanged, edited, added, removed, notesKept, notesMoved, renamedFrom} | null, conflicts}], missingPlayers, newNpcVoices, newPersonas, caseMatches, ok}" },
                    "400": { description: "Malformed episodes" },
                    "403": { description: "Not an admin" },
                },
            },
        },
        "/admin/episode-import": {
            post: {
                tags: ["Admin", "Episodes"],
                summary: "Import or update episodes, all or nothing (admin)",
                description:
                    "Same body as the preview, plus dryRun. Creates the new NPC voices and personas, then every episode and its " +
                    "messages in one transaction. Refuses the whole batch if a player has no account or any episode conflicts " +
                    "(recorded as a FAILED run). An episode whose season and number are already in the archive is updated in place: " +
                    "its details and messages come from the file, a line whose file names no persona keeps its persona stamp, and " +
                    "commentary notes follow their message (a removed message's notes go to the nearest kept one). Unchanged " +
                    "episodes are skipped.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["episodes"],
                                properties: { episodes: { type: "array", items: { type: "object" } }, dryRun: { type: "boolean", default: false } },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "The JobRun, with its log" },
                    "400": { description: "Malformed episodes" },
                    "403": { description: "Not an admin" },
                    "409": { description: "An episode import is already running" },
                },
            },
        },
        "/admin/messages/reassign": {
            post: {
                tags: ["Admin", "Messages"],
                summary: "Move transcript lines to another speaker, all or nothing (admin)",
                description:
                    "Sets characterId and personaId on the listed lines of one episode: a character (optionally as one of its personas), " +
                    "an NPC persona (characterId null), or a new NPC voice named by newNpcName (created in the same transaction, or " +
                    "reused if one has that name). Text, type, player and time never change. Recorded in the job history as " +
                    "'message-reassign' with each line's old and new speaker in the log. A failed run answers 400 with its summary.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["episodeTitle", "messageNos"],
                                properties: {
                                    episodeTitle: { type: "string" },
                                    messageNos: { type: "array", items: { type: "integer" }, minItems: 1, maxItems: 500 },
                                    characterId: { type: "integer", nullable: true },
                                    personaId: { type: "integer", nullable: true },
                                    newNpcName: { type: "string" },
                                    dryRun: { type: "boolean", default: false },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "The JobRun, with its log" },
                    "400": { description: "Bad input, or the run failed (e.g. a quote left with no speaker); nothing changed" },
                    "403": { description: "Not an admin" },
                    "409": { description: "A reassign is already running" },
                },
            },
        },
        "/admin/story-voices/reassign": {
            post: {
                tags: ["Admin", "Stories"],
                summary: "Move story dialogue from one voice to another, all or nothing (admin)",
                description:
                    "from/to are each {characterId, personaId?}, {personaId} (an NPC persona) or {speaker} (an NPC persona by name, " +
                    "matched case-insensitively; as `to` it's created if needed). A `from` character without personaId matches all its " +
                    "lines, whatever persona they show. Re-voices whole lines and in-paragraph quotes in the stories in scope (stories " +
                    "and/or seasons slugs; neither means every story); an NPC persona left with no lines anywhere is deleted. Transcript " +
                    "messages are not touched. Recorded as 'story-voice-fix'; the log lists per-story counts, then every changed line " +
                    "with its values before (the run's own snapshot). Use dryRun as the preview.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["from", "to"],
                                properties: {
                                    from: { type: "object", description: "{characterId, personaId?}, {personaId} or {speaker}" },
                                    to: { type: "object", description: "{characterId, personaId?}, {personaId} or {speaker}" },
                                    stories: { type: "array", items: { type: "string" } },
                                    seasons: { type: "array", items: { type: "string" } },
                                    dryRun: { type: "boolean", default: false },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "The JobRun, with its log" },
                    "400": { description: "Bad input or unknown slugs; nothing changed" },
                    "403": { description: "Not an admin" },
                    "409": { description: "A story voice fix is already running" },
                },
            },
        },
        "/admin/owner": {
            post: {
                tags: ["Admin"],
                summary: "Change who plays a character, owns an item, or wrote a story (admin)",
                description:
                    "character and item take exactly one user id (Character.creatorId is 'played by'); story takes one or more and " +
                    "replaces its authors. Recorded in the job history as 'owner-change' with the old and new usernames. A failed run " +
                    "(e.g. the new player already has a character with that name) answers 400 with its summary.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["kind", "id", "userIds"],
                                properties: {
                                    kind: { type: "string", enum: ["character", "item", "story"] },
                                    id: { type: "integer" },
                                    userIds: { type: "array", items: { type: "integer" }, minItems: 1 },
                                    dryRun: { type: "boolean", default: false },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "The JobRun, with its log" },
                    "400": { description: "Bad input, or the run failed; nothing changed" },
                    "403": { description: "Not an admin" },
                    "409": { description: "An owner change is already running" },
                },
            },
        },
        "/stories/import": {
            post: {
                tags: ["Stories"],
                summary: "Atomically import a whole story with its chapters and lines (any member, who is always credited as an author)",
                description:
                    "One transaction: the story, every chapter, and every line (numbered 1..n per chapter). Either all of it " +
                    "lands or none does. Duplicate detection: 409 when the slug or title (case-insensitive) is taken, or when " +
                    "the lines' text is identical to an existing story's (Story.contentHash). Body limit 10mb.",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["story", "chapters"],
                                properties: {
                                    importMeta: {
                                        type: "object",
                                        nullable: true,
                                        description:
                                            "How a Google Doc import read the doc, remembered on the story (Story.importMeta) so a " +
                                            "revision only asks about new colors. Omit it for other imports.",
                                        properties: {
                                            format: { type: "string", enum: ["prose", "script"] },
                                            colors: {
                                                type: "object",
                                                additionalProperties: { type: "string", nullable: true },
                                                description: "`#rrggbb` → speaker name, \"?\" for unnamed NPCs, or null for narration",
                                            },
                                        },
                                    },
                                    story: {
                                        type: "object",
                                        required: ["slug", "title"],
                                        properties: {
                                            slug: { type: "string", pattern: "^[a-z0-9]+(_[a-z0-9]+)*$" },
                                            title: { type: "string" },
                                            blurb: { type: "string" },
                                            authorIds: { type: "array", items: { type: "integer" } },
                                            publishedDate: { type: "string", format: "date-time" },
                                            themeColor: { type: "string" },
                                            themeColor2: { type: "string" },
                                            season: { type: "string", nullable: true, description: "Season title or slug" },
                                            format: { $ref: "#/components/schemas/StoryFormat" },
                                            canon: { type: "boolean", default: true, description: "false = outside continuity" },
                                        },
                                    },
                                    chapters: {
                                        type: "array",
                                        items: {
                                            type: "object",
                                            required: ["chapter_no", "lines"],
                                            properties: {
                                                chapter_no: { type: "integer", minimum: 0, description: "0 for a preface before Chapter 1" },
                                                title: { type: "string", nullable: true },
                                                lines: { type: "array", items: { $ref: "#/components/schemas/StoryLine" } },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "Story imported (same shape as GET /stories/{slug}, plus lineCount)" },
                    "400": { description: "Invalid payload — nothing was written" },
                    "401": { description: "Unauthorized" },
                    "409": { description: "Slug/title taken, or identical text already imported — nothing was written" },
                },
            },
        },
        "/stories/{slug}/import": {
            put: {
                tags: ["Stories"],
                summary: "Atomically replace a story's chapters and lines with a revised draft (story authors or admins)",
                description:
                    "One transaction: deletes every chapter and line, then writes the new ones (numbered 1..n per chapter). " +
                    "The story's id, slug, title, authors, season, blurb and theme are kept, and so is its published date unless the body " +
                    "sends `publishedDate`. Line numbers may shift. Body limit 10mb.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["chapters"],
                                properties: {
                                    publishedDate: {
                                        type: "string",
                                        format: "date",
                                        nullable: true,
                                        description: "YYYY-MM-DD. Omit it to keep the story's date; null clears it.",
                                    },
                                    importMeta: {
                                        type: "object",
                                        nullable: true,
                                        description:
                                            "How a Google Doc import read the doc, remembered on the story (Story.importMeta) so a " +
                                            "revision only asks about new colors. Omit it to keep the stored one.",
                                        properties: {
                                            format: { type: "string", enum: ["prose", "script"] },
                                            colors: {
                                                type: "object",
                                                additionalProperties: { type: "string", nullable: true },
                                                description: "`#rrggbb` → speaker name, \"?\" for unnamed NPCs, or null for narration",
                                            },
                                        },
                                    },
                                    chapters: {
                                        type: "array",
                                        items: {
                                            type: "object",
                                            required: ["chapter_no", "lines"],
                                            properties: {
                                                chapter_no: { type: "integer", minimum: 0 },
                                                title: { type: "string", nullable: true },
                                                lines: { type: "array", items: { $ref: "#/components/schemas/StoryLine" } },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "Story revised (same shape as GET /stories/{slug}, plus lineCount)" },
                    "400": { description: "Invalid draft — nothing was changed" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Not one of this story's authors, and not an admin" },
                    "404": { description: "No story with that slug" },
                    "409": { description: "The draft's text is identical to a different story — nothing was changed" },
                },
            },
        },
        "/stories/{slug}/published-date": {
            patch: {
                tags: ["Stories"],
                summary: "Set or clear a story's real-world publication date (story authors or admins)",
                description:
                    "A calendar date with no time, stored as midnight UTC: read it back as the first 10 characters of `publishedDate`. " +
                    "`null` clears it (a story still in progress has none). The one story metadata write open to a story's authors; " +
                    "the rest of PUT /stories/{slug} stays admin-only.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["publishedDate"],
                                properties: { publishedDate: { type: "string", format: "date", nullable: true, example: "2026-11-03" } },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "{ slug, publishedDate }" },
                    "400": { description: "Not a real YYYY-MM-DD date (or null) — nothing was changed" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Not one of this story's authors, and not an admin" },
                    "404": { description: "No story with that slug" },
                },
            },
        },
        "/stories/{slug}/voices": {
            patch: {
                tags: ["Stories"],
                summary: "Re-voice quotes while reading (story authors or admins)",
                description:
                    "Changes who speaks fragments that already have a voice: a segment of a NARRATION line (`segment` = its 0-based " +
                    "index), or a whole line (`segment` omitted). Each assignment gives the new voice as `speaker` (an NPC persona by " +
                    "name, found or created) or by id: `characterId` (optionally with one of its `personaId`s) or an NPC `personaId`. " +
                    "By-id requests are recorded in the job history as 'story-voice-name'. Narration can't become dialogue and text never " +
                    "changes. NPC personas left with no lines anywhere are deleted. One transaction: any invalid assignment rejects them all.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["assignments"],
                                properties: {
                                    assignments: {
                                        type: "array",
                                        minItems: 1,
                                        maxItems: 500,
                                        items: {
                                            type: "object",
                                            required: ["chapterNo", "lineNo"],
                                            properties: {
                                                chapterNo: { type: "integer" },
                                                lineNo: { type: "integer" },
                                                segment: { type: "integer", nullable: true },
                                                speaker: { type: "string", nullable: true, maxLength: 80, description: "An NPC persona by name" },
                                                characterId: { type: "integer", nullable: true },
                                                personaId: { type: "integer", nullable: true, description: "One of characterId's personas, or an NPC persona alone" },
                                            },
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "The updated lines as StoryLine, each with chapterNo and lineNo" },
                    "400": { description: "Invalid assignment (no voice to change, no such line, bad persona) — nothing was changed" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Not one of this story's authors, and not an admin" },
                    "404": { description: "No story with that slug" },
                },
            },
        },
        "/stories/{slug}/voices/carry": {
            post: {
                tags: ["Stories"],
                summary: "Pre-fill a revision draft's unnamed NPC voices (story authors or admins)",
                description:
                    "Takes a revision draft { chapters } (as for PUT /stories/{slug}/import) and returns it with each unnamed NPC fragment " +
                    "given the voice the same text has in the story now, matched by occurrence, plus how many it filled. Writes nothing.",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["chapters"],
                                properties: { chapters: { type: "array", items: { type: "object" } } },
                            },
                        },
                    },
                },
                responses: {
                    "200": { description: "{ chapters, filled }" },
                    "400": { description: "Invalid draft" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Not one of this story's authors, and not an admin" },
                    "404": { description: "No story with that slug" },
                },
            },
        },
        "/stories/{slug}": {
            get: {
                tags: ["Stories"],
                summary: "Get a story by slug with chapter summaries",
                security: [], // public — no token needed
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                responses: { "200": { description: "Story" }, "404": { description: "Not found" } },
            },
            put: {
                tags: ["Stories"],
                summary: "Update story metadata (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    content: { "application/json": { schema: { $ref: "#/components/schemas/Story" } } },
                },
                responses: { "200": { description: "Updated story" }, "403": { description: "Forbidden" } },
            },
            delete: {
                tags: ["Stories"],
                summary: "Delete a story with its chapters and lines (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                responses: { "204": { description: "Deleted" }, "403": { description: "Forbidden" } },
            },
        },
        "/stories/{slug}/chapters": {
            post: {
                tags: ["Stories"],
                summary: "Add a chapter (auto-numbered when chapter_no omitted) (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
                requestBody: {
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                properties: {
                                    title: { type: "string" },
                                    chapter_no: { type: "integer" },
                                },
                            },
                        },
                    },
                },
                responses: { "201": { description: "Chapter created" }, "401": { description: "Unauthorized" } },
            },
        },
        "/stories/{slug}/chapters/{chapterNo}": {
            put: {
                tags: ["Stories"],
                summary: "Retitle a chapter (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "slug", in: "path", required: true, schema: { type: "string" } },
                    { name: "chapterNo", in: "path", required: true, schema: { type: "integer" } },
                ],
                requestBody: {
                    content: {
                        "application/json": {
                            schema: { type: "object", properties: { title: { type: "string", nullable: true } } },
                        },
                    },
                },
                responses: { "200": { description: "Updated chapter" }, "401": { description: "Unauthorized" } },
            },
            delete: {
                tags: ["Stories"],
                summary: "Delete a chapter and its lines (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "slug", in: "path", required: true, schema: { type: "string" } },
                    { name: "chapterNo", in: "path", required: true, schema: { type: "integer" } },
                ],
                responses: { "204": { description: "Deleted" }, "403": { description: "Forbidden" } },
            },
        },
        "/stories/{slug}/chapters/{chapterNo}/lines": {
            get: {
                tags: ["Stories"],
                summary: "Get paginated lines in a chapter",
                security: [], // public — no token needed
                parameters: [
                    { name: "slug", in: "path", required: true, schema: { type: "string" } },
                    { name: "chapterNo", in: "path", required: true, schema: { type: "integer" } },
                    { name: "page", in: "query", schema: { type: "integer", default: 1 } },
                    { name: "limit", in: "query", schema: { type: "integer", default: 100 } },
                    { name: "search", in: "query", schema: { type: "string" }, description: "Full-text search within the chapter" },
                ],
                responses: { "200": { description: "Paginated lines; response also carries a `characters` array hydrating any Character referenced only inside segment spans" }, "404": { description: "Not found" } },
            },
            post: {
                tags: ["Stories"],
                summary: "Bulk-append lines to a chapter (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "slug", in: "path", required: true, schema: { type: "string" } },
                    { name: "chapterNo", in: "path", required: true, schema: { type: "integer" } },
                ],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["lines"],
                                properties: {
                                    lines: { type: "array", items: { $ref: "#/components/schemas/StoryLine" } },
                                },
                            },
                        },
                    },
                },
                responses: { "201": { description: "Lines created" }, "401": { description: "Unauthorized" } },
            },
        },
        "/stories/{slug}/chapters/{chapterNo}/lines/{lineNo}": {
            put: {
                tags: ["Stories"],
                summary: "Update a line (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [
                    { name: "slug", in: "path", required: true, schema: { type: "string" } },
                    { name: "chapterNo", in: "path", required: true, schema: { type: "integer" } },
                    { name: "lineNo", in: "path", required: true, schema: { type: "integer" } },
                ],
                requestBody: {
                    content: { "application/json": { schema: { $ref: "#/components/schemas/StoryLine" } } },
                },
                responses: { "200": { description: "Updated line" }, "401": { description: "Unauthorized" } },
            },
        },
        "/items": {
            get: {
                tags: ["Items"],
                summary: "List all items",
                security: [], // public — no token needed
                parameters: [{ name: "search", in: "query", schema: { type: "string" } }],
                responses: { "200": { description: "Array of items" } },
            },
            post: {
                tags: ["Items"],
                summary: "Create an item lore entry",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["name", "itemType", "description"],
                                properties: {
                                    name: { type: "string" },
                                    itemType: { $ref: "#/components/schemas/ItemType" },
                                    description: { type: "string" },
                                    image: { type: "string" },
                                    slug: {
                                        type: "string",
                                        pattern: "^[a-z0-9]+(_[a-z0-9]+)*$",
                                        description: "Defaults to a slugified name",
                                    },
                                },
                            },
                        },
                    },
                },
                responses: { "201": { description: "Item created" }, "401": { description: "Unauthorized" } },
            },
        },
        "/items/{id}": {
            get: {
                tags: ["Items"],
                summary: "Get an item by id, or by slug when the param isn't a bare integer",
                security: [], // public — no token needed
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" }, description: "Numeric id or slug" }],
                responses: { "200": { description: "Item" }, "404": { description: "Not found" } },
            },
            put: {
                tags: ["Items"],
                summary: "Update an item (owner or admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                requestBody: {
                    content: { "application/json": { schema: { $ref: "#/components/schemas/Item" } } },
                },
                responses: { "200": { description: "Updated item" }, "403": { description: "Forbidden" } },
            },
            delete: {
                tags: ["Items"],
                summary: "Delete an item (owner or admin)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: { "204": { description: "Deleted" }, "403": { description: "Forbidden" } },
            },
        },
        "/8ball": {
            get: {
                tags: ["8-Ball"],
                summary: "Shake the 8-ball for a weighted-random answer (YES:NO:MAYBE = 2:1:1, renormalized over non-empty types)",
                security: [], // public — no token needed
                responses: {
                    "200": { description: "A random answer" },
                    "404": { description: "No answers configured" },
                },
            },
        },
        "/8ball/answers": {
            get: {
                tags: ["8-Ball"],
                summary: "List all 8-ball answers, ordered by type then id",
                security: [], // public — no token needed
                responses: { "200": { description: "Array of answers" } },
            },
            post: {
                tags: ["8-Ball"],
                summary: "Add a new 8-ball answer (any authenticated user)",
                security: [{ bearerAuth: [] }],
                requestBody: {
                    required: true,
                    content: {
                        "application/json": {
                            schema: {
                                type: "object",
                                required: ["type", "text"],
                                properties: {
                                    type: { $ref: "#/components/schemas/EightBallAnswerType" },
                                    text: { type: "string" },
                                },
                            },
                        },
                    },
                },
                responses: {
                    "201": { description: "Answer created" },
                    "400": { description: "Validation error" },
                    "401": { description: "Unauthorized" },
                },
            },
        },
        "/8ball/answers/{id}": {
            delete: {
                tags: ["8-Ball"],
                summary: "Delete an 8-ball answer (admin only)",
                security: [{ bearerAuth: [] }],
                parameters: [{ name: "id", in: "path", required: true, schema: { type: "integer" } }],
                responses: {
                    "204": { description: "Deleted" },
                    "401": { description: "Unauthorized" },
                    "403": { description: "Forbidden — not an admin" },
                    "404": { description: "Not found" },
                },
            },
        },
        "/search": {
            get: {
                tags: ["Search"],
                summary: "Unified keyword search across characters, items, transcript messages, and story lines, grouped by category",
                security: [], // public — no token needed
                parameters: [
                    { name: "q", in: "query", required: true, schema: { type: "string" } },
                    {
                        name: "limit",
                        in: "query",
                        schema: { type: "integer", default: 5, minimum: 1, maximum: 50 },
                        description: "Per-category result cap in grouped mode (self-clamped to 20 there); page size in single-category mode (clamped to 50)",
                    },
                    {
                        name: "category",
                        in: "query",
                        schema: { type: "string", enum: ["messages", "storyLines", "commentaries"] },
                        description: "When set, switches to paginated single-category mode ({data,total,page,limit}) instead of the grouped response — backs the dedicated search-results page",
                    },
                    {
                        name: "page",
                        in: "query",
                        schema: { type: "integer", default: 1, minimum: 1 },
                        description: "Only used when category is set",
                    },
                    {
                        name: "sort",
                        in: "query",
                        schema: { type: "string", enum: ["relevance", "appearance"], default: "relevance" },
                        description: "Single-category mode: rank by match, or archive order (FF campaigns by number, then other seasons, then episode/story position)",
                    },
                    {
                        name: "dir",
                        in: "query",
                        schema: { type: "string", enum: ["asc", "desc"], default: "asc" },
                        description: "Direction of sort=appearance",
                    },
                    {
                        name: "exclude",
                        in: "query",
                        schema: { type: "string" },
                        description: "Single-category mode: comma-separated season slugs to leave out (stories with no campaign are always kept)",
                    },
                ],
                responses: {
                    "200": {
                        description: "Results grouped by category, or a paginated single category when ?category is set",
                        content: {
                            "application/json": { schema: { $ref: "#/components/schemas/SearchResults" } },
                        },
                    },
                    "400": { description: "Missing q" },
                },
            },
        },
    },
};

export default spec;
