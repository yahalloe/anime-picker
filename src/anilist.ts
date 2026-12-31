const API_URL = "https://graphql.anilist.co";
const REQUEST_TIMEOUT = 10_000;

export interface AnimeXml {
  id: string;
  title: string;
  status: string;
}

export interface AnimeDetails {
  id: string;
  title: string;
  englishTitle: string | null;
  cover: string | null;
  thumbnail: string | null;
  episodes: number | null;
  type: string | null;
  score: string | null;
}

interface AniListMedia {
  idMal: number;
  title: { romaji: string | null; english: string | null };
  coverImage: { extraLarge: string | null; large: string | null } | null;
  episodes: number | null;
  format: string | null;
  averageScore: number | null;
}

const QUERY = `query ($ids: [Int]) {
  Page(perPage: 50) {
    media(idMal_in: $ids, type: ANIME) {
      idMal
      title { romaji english }
      coverImage { extraLarge large }
      episodes
      format
      averageScore
    }
  }
}`;

const FORMATS: Record<string, string> = {
  TV_SHORT: "TV Short",
  MOVIE: "Movie",
  SPECIAL: "Special",
  MUSIC: "Music",
};

/** An error whose message can be shown to the visitor as it is. */
export class AniListError extends Error {}

/**
 * Looks up a batch of shows (at most 50) in one request, by MyAnimeList ID.
 * AniList doesn't have every show on MyAnimeList, so a missing one is returned
 * with the title from the list and no other details.
 */
export async function fetchAnimeDetails(
  shows: AnimeXml[],
  controller: AbortController
): Promise<Record<string, AnimeDetails>> {
  const ids = shows.map((show) => Number(show.id)).filter((id) => id > 0);
  const found = new Map<number, AniListMedia>();

  if (ids.length > 0) {
    for (const media of await requestMedia(ids, controller)) {
      if (!found.has(media.idMal)) found.set(media.idMal, media);
    }
  }

  return Object.fromEntries(
    shows.map((show) => {
      const media = found.get(Number(show.id));
      const details: AnimeDetails = {
        id: show.id,
        title: media?.title.romaji || show.title,
        englishTitle: media?.title.english || null,
        cover: media?.coverImage?.extraLarge ?? null,
        thumbnail: media?.coverImage?.large ?? null,
        episodes: media?.episodes ?? null,
        type: media?.format ? FORMATS[media.format] ?? media.format : null,
        // AniList scores out of 100. MyAnimeList, where the list comes from, uses 10.
        score: media?.averageScore ? (media.averageScore / 10).toFixed(1) : null,
      };
      return [show.id, details];
    })
  );
}

async function requestMedia(
  ids: number[],
  controller: AbortController
): Promise<AniListMedia[]> {
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: QUERY, variables: { ids } }),
      signal: controller.signal,
    });
    if (res.status === 429) {
      throw new AniListError(
        "AniList is getting too many requests. Please try again in a minute."
      );
    }
    if (!res.ok) throw new Error(`AniList responded with ${res.status}`);
    const media = (await res.json())?.data?.Page?.media;
    if (!Array.isArray(media)) throw new Error("Unexpected AniList response");
    return media;
  } finally {
    clearTimeout(timeout);
  }
}
