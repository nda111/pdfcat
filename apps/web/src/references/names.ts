// The family name in a person's name written as "Given Family", with what's of it: "Van Horn", "van der Maaten", "de la Torre".
// (The same file in pdfcat, references/names.ts, and bibcat, verify/names.ts: change both.)
const OF = /^(?:van|von|der|den|de|del|della|di|da|das|dos|du|la|le|ten|ter|zu|zur|bin|ibn|al|el)$/
/** (with a capital: of the family name too, but for a Vietnamese middle name) */
const CAPITAL = /^(?:Van|Von|Der|Den|De|Del|Della|Di|Da|Dos|Du|La|Le|Ter|El)$/, VIETNAMESE = /^(?:Nguy[eê]n|Tr[aâ]n|L[eê]|Ph[aạ]m|Ho[aà]ng|Hu[yỳ]nh|Phan|V[uũoõ]|[DĐ][aặ]ng|B[uù]i|[DĐ][oỗ]|H[oồ]|Ng[oô]|D[uư][oơ]ng|L[yý]|Tr[uư][oơ]ng|[DĐ]inh|L[aâ]m)$/u
const bare = (word: string) => word.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, (c) => (c === 'đ' ? 'd' : 'D'))
/** Its words, and which of them its family name starts with; what comes after it (Jr., III) apart */
export function nameParts(name: string): { given: string; family: string; suffix: string } {
  const parts = name.trim().split(/\s+/), suffix = parts.length > 2 && /^(?:jr|sr|ii|iii|iv)\.?$/i.test(parts.at(-1)!) ? parts.pop()! : ''
  const vietnamese = [parts[0]!, parts.at(-1)!].some((w) => VIETNAMESE.test(bare(w)))
  const of = parts.findIndex((p, i) => i > 0 && i < parts.length - 1 && (OF.test(p) || (!vietnamese && CAPITAL.test(p)))), at = of < 0 ? parts.length - 1 : of
  return { given: parts.slice(0, at).join(' '), family: parts.slice(at).join(' '), suffix }
}
export const familyOf = (name: string) => nameParts(name).family
