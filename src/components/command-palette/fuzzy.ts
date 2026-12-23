// Pure zero-dependency DP fuzzy subsequence scorer, Unicode-safe highlight splitter, and multi-word grouped command ranker.
import type { CommandItem } from './types.js'

export type MatchRange = readonly [start: number, end: number]

export interface FuzzyMatchResult {
  readonly score: number
  readonly ranges: readonly MatchRange[]
}

export interface HighlightChunk {
  readonly text: string
  readonly matched: boolean
}

export interface RankedCommandEntry {
  readonly item: CommandItem
  readonly score: number
  readonly labelRanges: readonly MatchRange[]
  readonly subtitleRanges: readonly MatchRange[]
  readonly group: string
}

export interface RankedCommandGroup {
  readonly name: string
  readonly entries: readonly RankedCommandEntry[]
}

export interface RankCommandOptions {
  readonly filter: boolean
  readonly recentIds?: readonly string[]
  readonly maxRecent?: number
  readonly recentGroupLabel: string
  readonly isRootPage: boolean
}

const MAX_DP_TEXT_LEN = 180
const MAX_DP_QUERY_LEN = 48

export function scoreFuzzyMatch(text: string, rawQuery: string): FuzzyMatchResult | null {
  const query = rawQuery.trim()
  if (query.length === 0) return { score: 0, ranges: [] }
  if (text.length === 0) return null

  const normalized = buildNormalizedMap(text)
  const queryNorm = query.replace(/\s+/g, '').toLowerCase()
  const queryRawLower = query.toLowerCase()
  if (queryNorm.length === 0) return { score: 0, ranges: [] }

  // 1. Scan all exact contiguous occurrences (including whitespace) and pick the highest-scoring boundary hit.
  let bestExact: FuzzyMatchResult | null = null
  let searchPos = 0
  while (searchPos <= normalized.lower.length - queryRawLower.length) {
    const idx = normalized.lower.indexOf(queryRawLower, searchPos)
    if (idx < 0) break
    const origStart = normalized.toOrigStart[idx] ?? 0
    const origEnd = normalized.toOrigEnd[idx + queryRawLower.length - 1] ?? text.length
    let score = 70 + queryRawLower.length * 15
    if (origStart === 0) score += 42
    else if (isWordBoundary(text, origStart)) score += 26
    score -= Math.min(20, origStart * 0.5)
    if (!bestExact || score > bestExact.score) {
      bestExact = { score, ranges: [[origStart, origEnd]] }
    }
    searchPos = idx + 1
  }
  if (bestExact) return bestExact

  // 2. Quick subsequence existence check before DP.
  if (!isSubsequence(normalized.lower, queryNorm)) return null

  // 3. Exact DP subsequence matcher (zero false negatives; guarantees optimal contiguous & boundary alignment).
  if (normalized.lower.length <= MAX_DP_TEXT_LEN && queryNorm.length <= MAX_DP_QUERY_LEN) {
    return runDpSubsequenceMatch(text, normalized, queryNorm)
  }

  // Fallback linear scan for unusually long strings beyond DP bounds.
  return runLinearSubsequenceMatch(text, normalized, queryNorm)
}

export function splitTextByRanges(
  text: string,
  ranges: readonly MatchRange[]
): readonly HighlightChunk[] {
  if (ranges.length === 0) return [{ text, matched: false }]
  const merged = mergeRanges(ranges)
  const chunks: HighlightChunk[] = []
  let cursor = 0
  for (const [start, end] of merged) {
    const clampedStart = Math.max(cursor, Math.min(text.length, start))
    const clampedEnd = Math.max(clampedStart, Math.min(text.length, end))
    if (clampedStart > cursor) {
      chunks.push({ text: text.slice(cursor, clampedStart), matched: false })
    }
    if (clampedEnd > clampedStart) {
      chunks.push({ text: text.slice(clampedStart, clampedEnd), matched: true })
    }
    cursor = clampedEnd
  }
  if (cursor < text.length) {
    chunks.push({ text: text.slice(cursor), matched: false })
  }
  return chunks
}

export function rankCommandItems(
  items: readonly CommandItem[],
  query: string,
  options: RankCommandOptions
): readonly RankedCommandGroup[] {
  const trimmed = query.trim()
  const useSearch = options.filter && trimmed.length > 0

  if (!useSearch) {
    const groupsMap = new Map<string, RankedCommandEntry[]>()
    const recentLimit = Math.max(0, options.maxRecent ?? 4)
    const usedInRecent = new Set<string>()

    if (
      options.isRootPage &&
      options.recentIds &&
      options.recentIds.length > 0 &&
      recentLimit > 0
    ) {
      const byId = new Map<string, CommandItem>()
      for (const item of items) byId.set(item.id, item)
      const recentEntries: RankedCommandEntry[] = []
      for (const rid of options.recentIds) {
        if (recentEntries.length >= recentLimit) break
        const found = byId.get(rid)
        if (found && !found.disabled && !usedInRecent.has(found.id)) {
          usedInRecent.add(found.id)
          recentEntries.push({
            item: found,
            score: 0,
            labelRanges: [],
            subtitleRanges: [],
            group: options.recentGroupLabel
          })
        }
      }
      if (recentEntries.length > 0) {
        groupsMap.set(options.recentGroupLabel, recentEntries)
      }
    }

    for (const item of items) {
      if (usedInRecent.has(item.id)) continue
      const groupName = item.group ?? ''
      let bucket = groupsMap.get(groupName)
      if (!bucket) {
        bucket = []
        groupsMap.set(groupName, bucket)
      }
      bucket.push({
        item,
        score: 0,
        labelRanges: [],
        subtitleRanges: [],
        group: groupName
      })
    }

    return Array.from(groupsMap.entries()).map(([name, entries]) => ({ name, entries }))
  }

  // Multi-word cross-field ranking: every whitespace-separated token must match at least one field.
  const tokens = trimmed.split(/\s+/).filter((t) => t.length > 0)
  const scored: RankedCommandEntry[] = []

  for (const item of items) {
    const evaluated = scoreCommandItem(item, trimmed, tokens)
    if (evaluated) scored.push(evaluated)
  }

  const sorted = scored.toSorted((a, b) => b.score - a.score)
  const grouped = new Map<string, RankedCommandEntry[]>()
  for (const entry of sorted) {
    let bucket = grouped.get(entry.group)
    if (!bucket) {
      bucket = []
      grouped.set(entry.group, bucket)
    }
    bucket.push(entry)
  }

  return Array.from(grouped.entries()).map(([name, entries]) => ({ name, entries }))
}

interface NormalizedTextMap {
  readonly lower: string
  readonly toOrigStart: readonly number[]
  readonly toOrigEnd: readonly number[]
}

function buildNormalizedMap(text: string): NormalizedTextMap {
  let lower = ''
  const toOrigStart: number[] = []
  const toOrigEnd: number[] = []
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i] ?? ''
    const folded = ch.toLowerCase()
    for (let j = 0; j < folded.length; j += 1) {
      lower += folded[j] ?? ''
      toOrigStart.push(i)
      toOrigEnd.push(i + 1)
    }
  }
  return { lower, toOrigStart, toOrigEnd }
}

function isWordBoundary(text: string, index: number): boolean {
  if (index <= 0) return true
  const prev = text[index - 1]
  const curr = text[index]
  if (!prev || !curr) return false
  if (/[\s\-_/.:()[\]—–]/.test(prev)) return true
  if (prev >= 'a' && prev <= 'z' && curr >= 'A' && curr <= 'Z') return true
  return false
}

function isSubsequence(haystack: string, needle: string): boolean {
  let hi = 0
  for (let ni = 0; ni < needle.length; ni += 1) {
    const found = haystack.indexOf(needle[ni] ?? '', hi)
    if (found < 0) return false
    hi = found + 1
  }
  return true
}

function runDpSubsequenceMatch(
  origText: string,
  normalized: NormalizedTextMap,
  query: string
): FuzzyMatchResult | null {
  const n = normalized.lower.length
  const m = query.length
  const NEG_INF = -1e9

  // matchScore[qi * n + ti] = best score matching query[0..qi] ending at normalized.lower[ti]
  // bestPrefix[qi * n + ti] = max_{k <= ti} matchScore[qi * n + k]
  const matchScore = new Float64Array(m * n)
  const bestPrefix = new Float64Array(m * n)
  const bestPrefixIdx = new Int32Array(m * n)
  const prevChoice = new Int32Array(m * n)
  matchScore.fill(NEG_INF)
  bestPrefix.fill(NEG_INF)
  bestPrefixIdx.fill(-1)
  prevChoice.fill(-1)

  for (let qi = 0; qi < m; qi += 1) {
    const qCh = query[qi]
    const rowOff = qi * n
    const prevRowOff = (qi - 1) * n
    let runningBest = NEG_INF
    let runningIdx = -1

    for (let ti = 0; ti < n; ti += 1) {
      if (normalized.lower[ti] === qCh) {
        const origIdx = normalized.toOrigStart[ti] ?? ti
        const charBonus = 8 + (origIdx === 0 ? 28 : isWordBoundary(origText, origIdx) ? 18 : 0)

        if (qi === 0) {
          matchScore[rowOff + ti] = charBonus - Math.min(12, origIdx * 0.35)
          prevChoice[rowOff + ti] = -1
        } else if (ti > 0) {
          // Option A: consecutive match from ti - 1
          const consecutivePrev = matchScore[prevRowOff + ti - 1] ?? NEG_INF
          const consecutiveScore =
            consecutivePrev > NEG_INF / 2 ? consecutivePrev + charBonus + 16 : NEG_INF

          // Option B: non-consecutive jump from best previous match <= ti - 1
          const jumpPrev = bestPrefix[prevRowOff + ti - 1] ?? NEG_INF
          const jumpIdx = bestPrefixIdx[prevRowOff + ti - 1] ?? -1
          const gapPenalty = jumpIdx >= 0 ? Math.min(10, (ti - jumpIdx - 1) * 0.6) : 0
          const jumpScore = jumpPrev > NEG_INF / 2 ? jumpPrev + charBonus - gapPenalty : NEG_INF

          if (consecutiveScore >= jumpScore && consecutiveScore > NEG_INF / 2) {
            matchScore[rowOff + ti] = consecutiveScore
            prevChoice[rowOff + ti] = ti - 1
          } else if (jumpScore > NEG_INF / 2) {
            matchScore[rowOff + ti] = jumpScore
            prevChoice[rowOff + ti] = jumpIdx
          }
        }
      }

      const curr = matchScore[rowOff + ti] ?? NEG_INF
      if (curr > runningBest) {
        runningBest = curr
        runningIdx = ti
      }
      bestPrefix[rowOff + ti] = runningBest
      bestPrefixIdx[rowOff + ti] = runningIdx
    }
  }

  const finalRowOff = (m - 1) * n
  const finalScore = bestPrefix[finalRowOff + n - 1] ?? NEG_INF
  let cursor = bestPrefixIdx[finalRowOff + n - 1] ?? -1
  if (cursor < 0 || finalScore <= NEG_INF / 2) return null

  const rawRanges: MatchRange[] = []
  for (let qi = m - 1; qi >= 0 && cursor >= 0; qi -= 1) {
    const start = normalized.toOrigStart[cursor] ?? cursor
    const end = normalized.toOrigEnd[cursor] ?? start + 1
    rawRanges.push([start, end])
    cursor = prevChoice[qi * n + cursor] ?? -1
  }
  rawRanges.reverse()

  return {
    score: finalScore,
    ranges: mergeRanges(rawRanges)
  }
}

function runLinearSubsequenceMatch(
  origText: string,
  normalized: NormalizedTextMap,
  query: string
): FuzzyMatchResult | null {
  const rawRanges: MatchRange[] = []
  let from = 0
  let score = 0
  for (let qi = 0; qi < query.length; qi += 1) {
    const hit = normalized.lower.indexOf(query[qi] ?? '', from)
    if (hit < 0) return null
    const start = normalized.toOrigStart[hit] ?? hit
    const end = normalized.toOrigEnd[hit] ?? start + 1
    rawRanges.push([start, end])
    score += 8 + (isWordBoundary(origText, start) ? 14 : 0)
    from = hit + 1
  }
  return { score, ranges: mergeRanges(rawRanges) }
}

function mergeRanges(ranges: readonly MatchRange[]): readonly MatchRange[] {
  if (ranges.length <= 1) return ranges
  const sorted = ranges.toSorted((a, b) => a[0] - b[0] || a[1] - b[1])
  const merged: MatchRange[] = []
  for (const [start, end] of sorted) {
    const last = merged[merged.length - 1]
    if (last && start <= last[1]) {
      merged[merged.length - 1] = [last[0], Math.max(last[1], end)]
    } else {
      merged.push([start, end])
    }
  }
  return merged
}

function scoreCommandItem(
  item: CommandItem,
  fullQuery: string,
  tokens: readonly string[]
): RankedCommandEntry | null {
  if (tokens.length <= 1) {
    return scoreSingleFieldToken(item, fullQuery)
  }

  // First check if the full multi-word query directly matches label/subtitle for a high phrase bonus.
  const phraseLabel = scoreFuzzyMatch(item.label, fullQuery)
  const phraseSub = item.subtitle ? scoreFuzzyMatch(item.subtitle, fullQuery) : null

  let totalScore = 0
  const labelRanges: MatchRange[] = []
  const subtitleRanges: MatchRange[] = []

  for (const token of tokens) {
    const tokenResult = scoreSingleFieldToken(item, token)
    if (!tokenResult) return null
    totalScore += tokenResult.score
    for (const r of tokenResult.labelRanges) labelRanges.push(r)
    for (const r of tokenResult.subtitleRanges) subtitleRanges.push(r)
  }

  if (phraseLabel) {
    totalScore += phraseLabel.score * 0.5
  } else if (phraseSub) {
    totalScore += phraseSub.score * 0.25
  }

  return {
    item,
    score: totalScore,
    labelRanges: mergeRanges(labelRanges),
    subtitleRanges: mergeRanges(subtitleRanges),
    group: item.group ?? ''
  }
}

function scoreSingleFieldToken(item: CommandItem, token: string): RankedCommandEntry | null {
  const labelMatch = scoreFuzzyMatch(item.label, token)
  const subtitleMatch = item.subtitle ? scoreFuzzyMatch(item.subtitle, token) : null
  let bestKeywordScore = -1
  if (item.keywords) {
    for (const kw of item.keywords) {
      const kwMatch = scoreFuzzyMatch(kw, token)
      if (kwMatch && kwMatch.score > bestKeywordScore) {
        bestKeywordScore = kwMatch.score
      }
    }
  }
  const groupMatch = item.group ? scoreFuzzyMatch(item.group, token) : null

  const bestScore = Math.max(
    labelMatch ? labelMatch.score * 1.4 : -1,
    subtitleMatch ? subtitleMatch.score * 0.9 : -1,
    bestKeywordScore >= 0 ? bestKeywordScore * 0.85 : -1,
    groupMatch ? groupMatch.score * 0.55 : -1
  )

  if (bestScore < 0) return null
  return {
    item,
    score: bestScore,
    labelRanges: labelMatch?.ranges ?? [],
    subtitleRanges: subtitleMatch?.ranges ?? [],
    group: item.group ?? ''
  }
}
