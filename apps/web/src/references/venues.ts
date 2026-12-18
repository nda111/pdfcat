// Which conference or journal a venue's name is of, however it's written, and when two are surely not the same one.
// (The same file in pdfcat, references/venues.ts, and bibcat, verify/venues.ts: change both.)

/** Those told apart, each with what it's called. A name that could be another's too isn't here: what isn't known is never said to differ. */
const CONFERENCES: [RegExp, string][] = [
  [/computer vision and pattern recognition|\bcvprw?\b/, 'CVPR'], [/international conference on computer vision(?! theory)|\biccvw?\b/, 'ICCV'], [/european conference on computer vision|\beccvw?\b/, 'ECCV'],
  [/winter conference on applications of computer vision|\bwacvw?\b/, 'WACV'], [/british machine vision conference|\bbmvc\b/, 'BMVC'], [/asian conference on computer vision|\baccv\b/, 'ACCV'],
  [/(?:advances in|conference on) neural information processing systems|\bneurips\b|\bnips\b/, 'NeurIPS'], [/international conference on learning representations|\biclr\b/, 'ICLR'], [/international conference on machine learning(?! and)|\bicml\b/, 'ICML'],
  [/artificial intelligence and statistics|\baistats\b/, 'AISTATS'], [/aaai conference on artificial intelligence|\baaai\b(?! acm)/, 'AAAI'], [/international joint conferences? on artificial intelligence|\bijcai\b/, 'IJCAI'],
  [/north american chapter of the association|\bnaacl\b/, 'NAACL'], [/european chapter of the association|\beacl\b/, 'EACL'], [/empirical methods in natural language|\bemnlp\b/, 'EMNLP'], [/annual meeting of the association for computational linguistics|\bacl\b/, 'ACL'],
  [/international conference on computational linguistics|\bcoling\b/, 'COLING'], [/\binterspeech\b/, 'Interspeech'], [/conference on acoustics speech|\bicassp\b/, 'ICASSP'], [/international conference on robotics and automation|\bicra\b/, 'ICRA'], [/conference on intelligent robots and systems|\biros\b/, 'IROS'],
  [/sigkdd|\bkdd\b/, 'KDD'], [/medical image computing and computer assisted|\bmiccai\b/, 'MICCAI'],
]
const JOURNALS: [RegExp, string][] = [
  [/transactions on pattern analysis and machine intelligence|\bt?pami\b/, 'TPAMI'], [/international journal of computer vision|\bijcv\b/, 'IJCV'], [/journal of machine learning research|\bjmlr\b/, 'JMLR'],
  [/transactions on machine learning research|\btmlr\b/, 'TMLR'], [/transactions of the association for computational linguistics|\btacl\b/, 'TACL'], [/transactions on image processing|\btip\b/, 'TIP'],
]
const plain = (name: string) => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/&amp;|&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
/** What it's known as, whether that's a journal, and whether it's a workshop there; null: not known */
export function knownVenue(name: string): { name: string; journal: boolean; workshop: boolean } | null {
  const text = plain(name), journal = JOURNALS.find(([is]) => is.test(text))?.[1], conference = journal ? undefined : CONFERENCES.find(([is]) => is.test(text))?.[1]
  return journal || conference ? { name: (journal ?? conference)!, journal: !!journal, workshop: /\bworkshops?\b|\b(?:cvpr|iccv|eccv|wacv)w\b/.test(text) } : null
}
/** Whether they're surely two venues. Not said where one of them isn't known, of a conference's paper and a journal's of the same name (it often came
 *  out in both), or of "Findings", which are called by the conference, by the association or by both. */
export function otherVenue(cited: string, found: string): boolean {
  const a = knownVenue(cited), b = knownVenue(found)
  return !!a && !!b && a.journal === b.journal && !/\bfindings\b/i.test(`${cited} ${found}`) && !/arxiv|\bcorr\b/i.test(`${cited} ${found}`) && (a.name !== b.name || a.workshop !== b.workshop)
}

/** A venue as OpenReview says it, without how the paper was shown there or that it was taken ("ICLR 2022 Oral", "Accepted by TMLR"). One that says it
 *  wasn't taken, or isn't yet ("Submitted to …", "(Withdrawn)"), stays as it is. */
export function venueAlone(venue: string): string {
  const told = venue.trim()
  if (/submitted|submission|withdrawn|reject|under review/i.test(told)) return told
  const alone = told.replace(/^accepted\s+(?:by|at|to|in|for)\s+/i, '').replace(/(?:[\s,–-]+\(?(?:conference\s+)?(?:oral|spotlight[\s-]?poster|spotlight|poster|talk|accept(?:ed)?|(?:notable[\s-]+)?top[\s-]*\d+\s*%)(?:\s+(?:presentation|paper))?\)?)+$/i, '').trim()
  return /^tmlr$/i.test(alone) ? 'Transactions on Machine Learning Research' : alone || told
}
