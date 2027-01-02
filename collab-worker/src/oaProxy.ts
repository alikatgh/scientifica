// Copyright (c) 2026 Aulenor LLC. All rights reserved.
// Strictly legal Open-Access PDF CORS relay & arXiv Atom search proxy for Scientifica Browser Workbench.
// Zero paywall bypass: enforces strict HTTPS domain allowlist, manual per-hop redirect re-validation,
// 25 MiB byte ceiling, and %PDF- magic-byte verification.

export const MAX_OA_PDF_BYTES = 25 * 1024 * 1024; // 25 MiB
const MAX_REDIRECT_HOPS = 5;

export const ALLOWED_OA_PDF_SUFFIXES: readonly string[] = [
  ".edu",
  ".ac.uk",
  ".edu.au",
  ".ac.jp",
  ".ac.nz",
  ".ac.il",
  ".ac.in",
  ".ac.kr",
  ".ac.cn",
  ".ac.za",
  ".ac.at",
  ".ac.be",
  ".ethz.ch",
  ".epfl.ch",
  ".uzh.ch",
  ".unibe.ch",
  ".unige.ch",
  ".unil.ch",
  ".mpg.de",
  ".inria.fr",
  ".cnrs.fr",
  ".tudelft.nl",
  ".uva.nl",
  ".uu.nl",
  ".ku.dk",
  ".dtu.dk",
  ".kth.se",
  ".aalto.fi",
  ".umontreal.ca",
  ".utoronto.ca",
  ".ubc.ca",
  ".mcgill.ca",
  ".uwaterloo.ca",
  ".gov",
];

export const ALLOWED_OA_PDF_HOSTS: readonly string[] = [
  "arxiv.org",
  "export.arxiv.org",
  "europepmc.org",
  "pmc.ncbi.nlm.nih.gov",
  "www.ncbi.nlm.nih.gov",
  "biorxiv.org",
  "medrxiv.org",
  "openreview.net",
  "proceedings.mlr.press",
  "aclanthology.org",
  "aclweb.org",
  "proceedings.neurips.cc",
  "papers.nips.cc",
  "neurips.cc",
  "nips.cc",
  "icml.cc",
  "iclr.cc",
  "ijcai.org",
  "aaai.org",
  "ojs.aaai.org",
  "cdn.aaai.org",
  "jmlr.org",
  "openaccess.thecvf.com",
  "cv-foundation.org",
  "isca-speech.org",
  "isca-archive.org",
  "semanticscholar.org",
  "pdfs.semanticscholar.org",
  "citeseerx.ist.psu.edu",
  "ceur-ws.org",
  "drops.dagstuhl.de",
  "journals.plos.org",
  "plos.org",
  "elifesciences.org",
  "cdn.elifesciences.org",
  "nature.com",
  "media.springernature.com",
  "link.springer.com",
  "springeropen.com",
  "frontiersin.org",
  "mdpi.com",
  "peerj.com",
  "biomedcentral.com",
  "jmir.org",
  "pnas.org",
  "science.org",
  "cell.com",
  "bmj.com",
  "academic.oup.com",
  "direct.mit.edu",
  "mitpressjournals.org",
  "nowpublishers.com",
  "cambridge.org",
  "onlinelibrary.wiley.com",
  "wiley.com",
  "dl.acm.org",
  "ieeexplore.ieee.org",
  "epubs.siam.org",
  "projecteuclid.org",
  "usenix.org",
  "link.aps.org",
  "journals.aps.org",
  "zenodo.org",
  "figshare.com",
  "ndownloader.figshare.com",
  "osf.io",
  "hal.science",
  "hal.archives-ouvertes.fr",
  "eprint.iacr.org",
  "escholarship.org",
  "publications.idiap.ch",
  "people.idsia.ch",
  "yann.lecun.com",
  "di.ens.fr",
  "cwi.nl",
  "iam.unibe.ch",
  "fki.tic.heia-fr.ch",
  "research.google",
  "storage.googleapis.com",
  "cdn.openai.com",
  "huggingface.co",
  "distill.pub",
  "github.io",
  "raw.githubusercontent.com",
  "scielo.br",
  "scielo.org",
  "chemrxiv.org",
  "eartharxiv.org",
  "psyarxiv.com",
  "socarxiv.org",
  "techrxiv.org",
  "preprints.org",
  "researchsquare.com",
  "f1000research.com",
  "core.ac.uk",
  "royalsocietypublishing.org",
  "iopscience.iop.org",
  "diva-portal.org",
  "d-nb.info",
  "nbn-resolving.org",
];

function isIpLiteral(hostname: string): boolean {
  const h = hostname.replace(/^\[|\]$/g, "");
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(h)) return true;
  if (h.includes(":")) return true; // IPv6 literal
  return false;
}

export function isAllowedOAPdfUrl(rawUrl: string): URL | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port && parsed.port !== "443") return null;

  const host = parsed.hostname.toLowerCase();
  if (!host || host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    return null;
  }
  if (isIpLiteral(host)) return null;

  const allowed =
    ALLOWED_OA_PDF_HOSTS.some(dom => host === dom || host.endsWith(`.${dom}`)) ||
    ALLOWED_OA_PDF_SUFFIXES.some(suf => host.endsWith(suf));
  return allowed ? parsed : null;
}

export interface ArxivEntryDTO {
  arxivID: string;
  title: string;
  authors: string;
  year: number | null;
  published: string;
  abstractText: string;
  pdfUrl: string;
  doi?: string;
  venue: string;
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\s+/g, " ")
    .trim();
}

export function parseArxivAtomXml(xml: string): ArxivEntryDTO[] {
  const entries: ArxivEntryDTO[] = [];
  const entryRe = /<entry>([\s\S]*?)<\/entry>/gi;
  let m: RegExpExecArray | null;
  while ((m = entryRe.exec(xml)) !== null) {
    const block = m[1] ?? "";
    const idRaw = /<id>([\s\S]*?)<\/id>/i.exec(block)?.[1]?.trim() ?? "";
    const arxivID = idRaw
      .replace(/^https?:\/\/arxiv\.org\/abs\//i, "")
      .replace(/v\d+$/i, "")
      .trim();
    if (!arxivID) continue;

    const title = decodeXmlEntities(/<title>([\s\S]*?)<\/title>/i.exec(block)?.[1] ?? "");
    const summary = decodeXmlEntities(/<summary>([\s\S]*?)<\/summary>/i.exec(block)?.[1] ?? "");
    const published = /<published>([\s\S]*?)<\/published>/i.exec(block)?.[1]?.trim() ?? "";
    const yearMatch = /^(\d{4})/.exec(published);
    const year = yearMatch ? Number(yearMatch[1]) : null;

    const authorNames: string[] = [];
    const authorRe = /<author>\s*<name>([\s\S]*?)<\/name>/gi;
    let am: RegExpExecArray | null;
    while ((am = authorRe.exec(block)) !== null) {
      const name = decodeXmlEntities(am[1] ?? "");
      if (name) authorNames.push(name);
    }

    const doiRaw = /<arxiv:doi[^>]*>([\s\S]*?)<\/arxiv:doi>/i.exec(block)?.[1]?.trim();
    const primaryCat = /<arxiv:primary_category[^>]*term="([^"]+)"/i.exec(block)?.[1];
    const journalRef = /<arxiv:journal_ref[^>]*>([\s\S]*?)<\/arxiv:journal_ref>/i.exec(block)?.[1];

    entries.push({
      arxivID,
      title: title || `arXiv:${arxivID}`,
      authors: authorNames.length > 0 ? authorNames.slice(0, 8).join(", ") : "Unknown Author",
      year,
      published,
      abstractText: summary,
      pdfUrl: `https://arxiv.org/pdf/${arxivID.split("/").map(encodeURIComponent).join("/")}.pdf`,
      doi: doiRaw ? decodeXmlEntities(doiRaw) : undefined,
      venue: journalRef ? decodeXmlEntities(journalRef) : primaryCat ? `arXiv (${primaryCat})` : "arXiv",
    });
  }
  return entries;
}

export async function handleOAPdfProxy(
  urlParam: string | null,
  extraHeaders: Record<string, string>,
  fetcher: typeof fetch = fetch
): Promise<Response> {
  if (!urlParam) {
    return new Response(JSON.stringify({ error: "Missing 'url' query parameter." }), {
      status: 400,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  let current = isAllowedOAPdfUrl(urlParam);
  if (!current) {
    return new Response(
      JSON.stringify({
        error: "URL host is not on the legal Open-Access scholarly repository allowlist.",
      }),
      {
        status: 403,
        headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
      }
    );
  }

  let upstream: Response | null = null;
  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
    let res: Response;
    try {
      res = await fetcher(current.toString(), {
        method: "GET",
        redirect: "manual",
        signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(20_000) : undefined,
        headers: {
          "User-Agent": "Scientifica/6.4 (https://scientifica.aulenor.com; Open-Access PDF reader)",
          Accept: "application/pdf,*/*;q=0.8",
        },
      });
    } catch {
      return new Response(JSON.stringify({ error: "Upstream OA repository timed out or failed." }), {
        status: 504,
        headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
      });
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      void res.body?.cancel();
      if (!loc) {
        return new Response(JSON.stringify({ error: "Upstream redirect missing Location header." }), {
          status: 502,
          headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
        });
      }
      let resolved: string;
      try {
        resolved = new URL(loc, current).toString();
      } catch {
        return new Response(JSON.stringify({ error: "Invalid upstream redirect URL." }), {
          status: 502,
          headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
        });
      }
      const nextAllowed = isAllowedOAPdfUrl(resolved);
      if (!nextAllowed) {
        return new Response(
          JSON.stringify({ error: "Upstream redirected outside allowed Open-Access domains." }),
          {
            status: 403,
            headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
          }
        );
      }
      current = nextAllowed;
      continue;
    }

    upstream = res;
    break;
  }

  if (!upstream) {
    return new Response(JSON.stringify({ error: "Too many upstream redirects." }), {
      status: 502,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  if (!upstream.ok) {
    void upstream.body?.cancel();
    return new Response(
      JSON.stringify({ error: `Upstream OA repository returned HTTP ${upstream.status}.` }),
      {
        status: upstream.status === 404 ? 404 : 502,
        headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
      }
    );
  }

  const contentLength = Number(upstream.headers.get("content-length") ?? "0");
  if (contentLength > MAX_OA_PDF_BYTES) {
    void upstream.body?.cancel();
    return new Response(JSON.stringify({ error: "PDF exceeds 25 MiB browser download cap." }), {
      status: 413,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  const reader = upstream.body?.getReader();
  if (!reader) {
    return new Response(JSON.stringify({ error: "Empty upstream body." }), {
      status: 502,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  // O(1) RAM: inspect ONLY the first <=1024 bytes for %PDF- magic bytes before streaming!
  const headChunks: Uint8Array[] = [];
  let headBytes = 0;
  let streamEnded = false;
  try {
    while (headBytes < 1024) {
      const { done, value } = await reader.read();
      if (done) {
        streamEnded = true;
        break;
      }
      if (value && value.byteLength > 0) {
        headBytes += value.byteLength;
        if (headBytes > MAX_OA_PDF_BYTES) {
          await reader.cancel();
          reader.releaseLock();
          return new Response(JSON.stringify({ error: "PDF exceeds 25 MiB browser download cap." }), {
            status: 413,
            headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
          });
        }
        headChunks.push(value);
      }
    }
  } catch {
    reader.releaseLock();
    return new Response(JSON.stringify({ error: "Upstream read interrupted." }), {
      status: 502,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  const probeLen = Math.min(1024, headBytes);
  const probe = new Uint8Array(probeLen);
  let probeOff = 0;
  for (const c of headChunks) {
    const take = Math.min(c.byteLength, probeLen - probeOff);
    if (take > 0) {
      probe.set(c.subarray(0, take), probeOff);
      probeOff += take;
    }
  }
  const headText = new TextDecoder("latin1").decode(probe);
  if (!headText.includes("%PDF-")) {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
    return new Response(
      JSON.stringify({
        error: "Target URL did not return a direct PDF (likely gated or publisher landing page).",
      }),
      {
        status: 422,
        headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
      }
    );
  }

  // If the entire PDF fit in the initial chunks, return directly; otherwise stream with O(1) RAM cap!
  let streamedBytes = headBytes;
  const bodyStream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const c of headChunks) controller.enqueue(c);
      if (streamEnded) {
        reader.releaseLock();
        controller.close();
      }
    },
    async pull(controller) {
      if (streamEnded) return;
      try {
        const { done, value } = await reader.read();
        if (done) {
          streamEnded = true;
          reader.releaseLock();
          controller.close();
          return;
        }
        if (value && value.byteLength > 0) {
          streamedBytes += value.byteLength;
          if (streamedBytes > MAX_OA_PDF_BYTES) {
            streamEnded = true;
            await reader.cancel().catch(() => {});
            reader.releaseLock();
            controller.error(new Error("PDF exceeds 25 MiB browser download cap."));
            return;
          }
          controller.enqueue(value);
        }
      } catch (err) {
        streamEnded = true;
        reader.releaseLock();
        controller.error(err);
      }
    },
    async cancel() {
      streamEnded = true;
      await reader.cancel().catch(() => {});
      try {
        reader.releaseLock();
      } catch {
        // already released
      }
    },
  });

  const outHeaders: Record<string, string> = {
    "Content-Type": "application/pdf",
    "Cache-Control": "public, max-age=3600",
    "X-Content-Type-Options": "nosniff",
    "X-Scientifica-OA-Host": current.hostname,
    ...extraHeaders,
  };
  if (contentLength > 0) {
    outHeaders["Content-Length"] = String(contentLength);
  } else if (streamEnded) {
    outHeaders["Content-Length"] = String(headBytes);
  }

  return new Response(bodyStream, {
    status: 200,
    headers: outHeaders,
  });
}

export async function handleArxivSearchProxy(
  query: string | null,
  maxParam: string | null,
  sortParam: string | null,
  extraHeaders: Record<string, string>,
  fetcher: typeof fetch = fetch
): Promise<Response> {
  const q = (query ?? "").trim();
  if (!q) {
    return new Response(JSON.stringify({ results: [] }), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  const maxResults = Math.max(1, Math.min(25, Number.parseInt(maxParam ?? "12", 10) || 12));
  const sortBy = sortParam === "newest" ? "submittedDate" : "relevance";
  const cleanId = q.replace(/^arXiv:\s*/i, "").trim();
  const isDirectId = /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(v\d+)?$/.test(cleanId);
  const apiUrl = isDirectId
    ? `https://export.arxiv.org/api/query?id_list=${encodeURIComponent(cleanId)}`
    : `https://export.arxiv.org/api/query?search_query=all:${encodeURIComponent(q)}&start=0&max_results=${maxResults}&sortBy=${sortBy}&sortOrder=descending`;

  const res = await fetcher(apiUrl, {
    signal: typeof AbortSignal !== "undefined" && "timeout" in AbortSignal ? AbortSignal.timeout(15_000) : undefined,
    headers: {
      "User-Agent": "Scientifica/6.4 (https://scientifica.aulenor.com; Open-Access literature search)",
    },
  });
  if (!res.ok) {
    return new Response(JSON.stringify({ error: `arXiv API returned HTTP ${res.status}.` }), {
      status: 502,
      headers: { "Content-Type": "application/json; charset=utf-8", ...extraHeaders },
    });
  }

  const xml = await res.text();
  const results = parseArxivAtomXml(xml);
  return new Response(JSON.stringify({ results }), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
      ...extraHeaders,
    },
  });
}
