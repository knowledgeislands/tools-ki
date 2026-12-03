import art from '../../assets/banner-art.txt' with { type: 'text' }
import { KiError } from '../../core/errors.ts'
import type {
  WorkPackageBanner,
  WorkPackageBlock,
  WorkPackageItem,
  WorkPackageMeeting,
  WorkPackageRelease
} from '../../core/work/package.ts'

/** The scroll's four lines sit at these lines of the art, each between the `|` marks at these columns. */
const SCROLL_FIRST_LINE = 5
const SCROLL_START = 17
const SCROLL_WIDTH = 54
const SEPARATOR = '  ·  '

/**
 * The counts line's and the items' fixed words, as the ki-coordination standard writes them: the robot's and the
 * owner's do and defer under their one glyph each, then blocked, parked and, in Project work, records to accept.
 */
const WORDS = {
  join: ' · ',
  robot: '🤖',
  owner: '👤',
  blocked: '⛔',
  parked: '🅿️',
  accept: '📥',
  do: 'do',
  defer: 'defer',
  ownerHolder: 'owner',
  blockedView: 'blocked',
  parkedView: 'parked',
  acceptView: 'to accept',
  at: 'at',
  until: 'until',
  after: 'after',
  step: 'step',
  more: 'more in the change documents'
} as const

/** The most items each do or defer pile lists before its rest line; the counts line always counts them all. */
const PILE_CAP = 3

export interface BannerOptions {
  /** Full prints the art, the roadmap and the package lines; short is the Medium and Short layouts' banner. */
  readonly layout: 'full' | 'short'
  readonly art: boolean
  /** Runs the session has running, each `<what> · run/<name> · at <time>`, listed but not counted. */
  readonly runs: readonly string[]
  /** Work the session has deferred, each `<what> · <holder> · <release>`, listed under its holder but not counted. */
  readonly deferred: readonly string[]
  /** Stuck work the session sees, each `<what> stuck · <holder> · at <time>`, listed under `⛔` but not counted. */
  readonly stuck: readonly string[]
  /** The query tags the session's reply shows, which lead the `👤 do` pile in this order; a stale one is skipped. */
  readonly asks: readonly string[]
  /** Live items from the session, each `<glyph> do · <what> · <holder> · at <time>` or the like. */
  readonly items: readonly string[]
  /** The F7 line's text after `↪️`, while the work heads for a hold or a handoff. */
  readonly headingFor?: string
  /** The meetings the session sits in, each with the other participants it works with there, for the F8 line. */
  readonly meetings: readonly WorkPackageMeeting[]
  /** The scroll's host; needed only when the art is printed. */
  readonly host?: string
  readonly now: Date
  /** An IANA time zone, or undefined for the host's own. */
  readonly timeZone?: string
}

interface LocalTime {
  readonly day: string
  readonly weekday: string
  readonly date: string
  readonly time: string
  readonly zone: string
}

const localTime = (moment: Date, timeZone: string | undefined): LocalTime => {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone,
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZoneName: 'short'
    })
      .formatToParts(moment)
      .map((part) => [part.type, part.value])
  ) as Record<string, string>
  return {
    day: `${parts['year']}-${parts['month']}-${parts['day']}`,
    weekday: parts['weekday'] as string,
    date: `${parts['day']} ${parts['month']} ${parts['year']}`,
    time: `${parts['hour']}:${parts['minute']}`,
    // Bun's ICU names winter London `GMT+0` where Node's names it `GMT`; the banner says `GMT` either way.
    zone: (parts['timeZoneName'] as string).replace(/^GMT\+0$/, 'GMT')
  }
}

/** A friendly local time: the time alone today, `yesterday` before it, or the weekday and date further back. */
const friendly = (value: string, options: BannerOptions, zone: boolean): string => {
  const moment = localTime(new Date(value), options.timeZone)
  const clock = zone ? `${moment.time} ${moment.zone}` : moment.time
  if (moment.day === localTime(options.now, options.timeZone).day) return clock
  if (moment.day === localTime(new Date(options.now.getTime() - 86_400_000), options.timeZone).day)
    return `yesterday ${clock}`
  return `${moment.weekday} ${moment.date.replace(/ \d+$/, '')} ${clock}`
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

const onHold = (banner: WorkPackageBanner): boolean => banner.hold !== null

interface Piles {
  readonly robotDo: readonly WorkPackageItem[]
  readonly robotDefer: readonly WorkPackageItem[]
  readonly ownerDo: readonly WorkPackageItem[]
  readonly ownerDefer: readonly WorkPackageItem[]
  /** Every item carrying a Blocked clause, whoever holds it, the longest blocked first. */
  readonly blocked: readonly (WorkPackageItem & { readonly blocked: WorkPackageBlock })[]
}

const isBlocked = (item: WorkPackageItem): item is WorkPackageItem & { readonly blocked: WorkPackageBlock } =>
  item.blocked !== null

/**
 * The package's open questions and steps: the blocked ones in their own pile, never do or defer, and the rest by
 * holder, the owner's or an agent's, and by do or defer.
 */
const piles = (banner: WorkPackageBanner): Piles => {
  const items = [...banner.queries, ...banner.steps]
  const moving = items.filter((item) => !isBlocked(item))
  const owner = moving.filter((item) => item.holder === WORDS.ownerHolder)
  const robot = moving.filter((item) => item.holder !== WORDS.ownerHolder)
  return {
    robotDo: robot.filter((item) => item.release === null),
    robotDefer: robot.filter((item) => item.release !== null),
    ownerDo: owner.filter((item) => item.release === null),
    ownerDefer: owner.filter((item) => item.release !== null),
    blocked: items
      .filter(isBlocked)
      .sort((left, right) => Date.parse(left.blocked.since) - Date.parse(right.blocked.since))
  }
}

/** What waits on Kris: what he has to do now, and on hold the parked queries too. */
const waiting = (banner: WorkPackageBanner): number =>
  piles(banner).ownerDo.length + (onHold(banner) ? banner.parked : 0)

/** The scroll's state, in Kris's terms: the hold or finish, or whether anything waits on him. */
const scrollState = (banner: WorkPackageBanner): string => {
  if (banner.hold) return banner.hold.kind === 'paused' ? 'ON HOLD' : 'SNOOZING'
  if (banner.state === 'finished') return 'FINISHED'
  const withOwner = banner.state === 'with-supervisor' || banner.state === 'handoff-to-supervisor'
  return withOwner || waiting(banner) > 0 ? 'WITH YOU' : 'ALL CLEAR'
}

/** Centres a line in the scroll's space, any odd space going on the right. */
const centreScrollLine = (text: string): string => {
  const width = [...text].length
  if (width > SCROLL_WIDTH)
    throw new KiError(`scroll line is ${width} characters, over the scroll's ${SCROLL_WIDTH}: ${text}`)
  const left = Math.floor((SCROLL_WIDTH - width) / 2)
  return `${' '.repeat(left)}${text}${' '.repeat(SCROLL_WIDTH - width - left)}`
}

const renderArt = (banner: WorkPackageBanner, options: BannerOptions): string => {
  if (options.host === undefined)
    throw new KiError(
      'no host for the art scroll',
      2,
      "pass --host <name>, set [rig] name in the rig's cairn/config.toml, or leave the art out with --no-art"
    )
  const count = (value: number, words: string): string => `${value === 0 ? 'nothing' : value} ${words}`
  const now = localTime(options.now, options.timeZone)
  const running = banner.hold || banner.state === 'finished' ? 0 : options.runs.length
  const scroll = [
    `${options.host.toUpperCase()}${SEPARATOR}${scrollState(banner)}`,
    '',
    `${count(waiting(banner), 'waiting on you')}${SEPARATOR}${count(running, 'running')}`,
    `${now.weekday} ${now.date}${SEPARATOR}${now.time} ${now.zone}`
  ]
  const lines = art.trimEnd().split('\n')
  scroll.forEach((text, index) => {
    const line = lines[SCROLL_FIRST_LINE + index] as string
    lines[SCROLL_FIRST_LINE + index] =
      `${line.slice(0, SCROLL_START)}${centreScrollLine(text)}${line.slice(SCROLL_START + SCROLL_WIDTH)}`
  })
  return ['```text', ...lines, '```'].join('\n')
}

const heading = (banner: WorkPackageBanner, at: string): string => {
  switch (banner.state) {
    case 'with-worker':
      return `### 🤖 With worker · at ${at}`
    case 'handoff-to-supervisor':
      return `### 🤖 → 👤 Handoff to supervisor ·${banner.blocking ? ' blocked ·' : ''} at ${at}`
    case 'with-supervisor':
      return `### 👤 With supervisor · at ${at}`
    case 'handoff-to-worker':
      return `### 👤 → 🤖 Handoff to worker · at ${at}`
    case 'handoff':
      return `### → 🎯 Handoff to ${banner.target} · at ${at}`
    case 'on-hold': {
      const hold = banner.hold as NonNullable<WorkPackageBanner['hold']>
      if (hold.kind === 'paused') return `### ⏸️ On hold · paused until ${hold.release} · at ${at}`
      return `### 💤 Snoozing (on hold) ·${hold.idle ? ' idle ·' : ''} at ${at}`
    }
    default:
      return `### 🏁 Finished · ${banner.label} closed at ${at}`
  }
}

const countsLine = (banner: WorkPackageBanner): string | undefined => {
  const parked = `🅿️ ${plural(banner.parked, 'query', 'queries')} parked`
  if (banner.hold?.kind === 'paused') return `⏸️ drained · ${parked}`
  if (banner.hold) return `💤 waiting for a message · ${parked}`
  if (banner.state === 'finished') return undefined
  const pile = piles(banner)
  return [
    `${WORDS.robot} ${pile.robotDo.length} ${WORDS.do}`,
    `${pile.robotDefer.length} ${WORDS.defer}`,
    `${WORDS.owner} ${pile.ownerDo.length} ${WORDS.do}`,
    `${pile.ownerDefer.length} ${WORDS.defer}`,
    `${WORDS.blocked} ${pile.blocked.length} ${WORDS.blockedView}`,
    `${WORDS.parked} ${banner.parked} ${WORDS.parkedView}`,
    ...(banner.toAccept > 0 ? [`${WORDS.accept} ${banner.toAccept} ${WORDS.acceptView}`] : [])
  ].join(WORDS.join)
}

const roadmapLine = (banner: WorkPackageBanner): string => {
  const roadmap = banner.roadmap
  if (!roadmap) return '🗺️ roadmap · none'
  return [
    '🗺️ roadmap',
    plural(roadmap.records, 'record', 'records'),
    `${roadmap.open} open`,
    `${roadmap.done} done awaiting prune`,
    plural(roadmap.ideas, 'idea', 'ideas')
  ].join(' · ')
}

const packageLine = (banner: WorkPackageBanner): string =>
  `📦 package · changes ${banner.changes} · open ${banner.queries.length} · held ${banner.held} · meetings ${banner.meetings}`

/** A deferred item's release in local time: `until 4 December`, `until 4 December 16:30`, or `after <change> (<n>)`. */
const releaseText = (release: WorkPackageRelease, options: BannerOptions): string => {
  if ('until' in release) {
    const moment = localTime(new Date(release.until), release.time ? options.timeZone : 'UTC')
    const day = moment.date.replace(/ \d+$/, '')
    return `${WORDS.until} ${release.time ? `${day} ${moment.time}` : day}`
  }
  const change = release.package === null ? release.after : `${release.package} ${release.after}`
  return `${WORDS.after} ${change}${release.step === null ? '' : ` ${WORDS.step} ${release.step}`}`
}

/**
 * A blocked item's `since` in local time: the time alone today, else `2 December 16:30`, or the day alone, as
 * `2 December`, where the clause gives no time.
 */
const sinceText = (block: WorkPackageBlock, options: BannerOptions): string => {
  const moment = localTime(new Date(block.since), block.time ? options.timeZone : 'UTC')
  const day = moment.date.replace(/ \d+$/, '')
  if (!block.time) return day
  return moment.day === localTime(options.now, options.timeZone).day ? moment.time : `${day} ${moment.time}`
}

/** A blocked item from the package's files, `⛔ <what> · <holder> · at <since>`, its holder and `since` its clause's. */
const blockedItem = (item: WorkPackageItem & { readonly blocked: WorkPackageBlock }, options: BannerOptions): string =>
  [`${WORDS.blocked} ${item.what}`, item.holder, `${WORDS.at} ${sinceText(item.blocked, options)}`].join(WORDS.join)

/** An item from the package's files: `<glyph> do · <what> · <holder> · at <time>`, or `<glyph> defer` and its release. */
const fileItem = (glyph: string, item: WorkPackageItem, options: BannerOptions): string =>
  item.release === null
    ? [`${glyph} ${WORDS.do}`, item.what, item.holder, `${WORDS.at} ${friendly(item.revised, options, false)}`].join(
        WORDS.join
      )
    : [`${glyph} ${WORDS.defer}`, item.what, item.holder, releaseText(item.release, options)].join(WORDS.join)

/** The standard's item order, the counts line's: each glyph's do, then its defer, then blocked and parked. */
const ITEM_GROUPS = ['🤖 do', '🤖 defer', '👤 do', '👤 defer', '⛔', '🅿️'] as const
type ItemGroup = (typeof ITEM_GROUPS)[number]

/** The group a given item joins: `<glyph> defer` by its lead, any other item under a do glyph as do, or none. */
const groupOf = (item: string): ItemGroup | undefined => {
  for (const glyph of [WORDS.robot, WORDS.owner] as const)
    if (item.startsWith(glyph)) return item.startsWith(`${glyph} ${WORDS.defer} `) ? `${glyph} defer` : `${glyph} do`
  return ITEM_GROUPS.find((group) => item.startsWith(group))
}

/** A session item's holder: the part after its what, a `do` or `defer` lead counted before the what where it has one. */
const sessionHolder = (item: string): string => {
  const parts = item.split(WORDS.join)
  return (/ (?:do|defer)$/.test(parts[0] as string) ? parts[2] : parts[1]) ?? ''
}

/**
 * One pile's lines, strictly capped: the session's own items first, then the oldest of the package's, at most three
 * in all, then one rest line counting every other, the session's included, and naming their holders.
 */
const pileLines = (
  glyph: string,
  session: readonly string[],
  items: readonly WorkPackageItem[],
  options: BannerOptions
): readonly string[] => {
  const all = [
    ...session.map((line) => ({ line, holder: sessionHolder(line) })),
    ...items.map((item) => ({ line: fileItem(glyph, item, options), holder: item.holder }))
  ]
  const hidden = all.slice(PILE_CAP)
  const holders = [...new Set(hidden.map((item) => item.holder).filter(Boolean))].join(', ')
  return [
    ...all.slice(0, PILE_CAP).map((item) => item.line),
    ...(hidden.length ? [`${glyph} ${hidden.length} ${WORDS.more}${holders ? `${WORDS.join}${holders}` : ''}`] : [])
  ]
}

/** The owner's do pile with the tags the reply shows taken out, in the order given; a stale tag is left out (`staleAsks`). */
const askedFirst = (
  ownerDo: readonly WorkPackageItem[],
  asks: readonly string[]
): { readonly asked: readonly WorkPackageItem[]; readonly others: readonly WorkPackageItem[] } => {
  const asked = [...new Set(asks)].flatMap((tag) => ownerDo.filter((candidate) => candidate.what === tag))
  return { asked, others: ownerDo.filter((item) => !asked.includes(item)) }
}

/**
 * Why an asked tag is stale, naming no open question or a parked, deferred or blocked one; undefined when it is open
 * with the owner to do.
 */
const staleReason = (banner: WorkPackageBanner, tag: string): string | undefined => {
  const questions = banner.queries.filter((candidate) => candidate.what === tag)
  if (questions.some((question) => question.release === null && question.blocked === null)) return undefined
  if (questions.some(isBlocked)) return `its question in ${banner.id} is blocked`
  if (questions.length) return `its question in ${banner.id} is deferred`
  return banner.parkedTags.includes(tag)
    ? `its question in ${banner.id} is parked`
    : `no open question in ${banner.id} has that tag`
}

/**
 * One warning for each stale tag the reply shows, each named once: the banner skips such a tag and fills the owner's
 * do as usual, since a banner never fails over one stale tag.
 */
export const staleAsks = (banner: WorkPackageBanner, asks: readonly string[]): readonly string[] =>
  [...new Set(asks)].flatMap((tag) => {
    const reason = staleReason(banner, tag)
    return reason === undefined ? [] : [`--ask ${tag} is skipped, as ${reason}`]
  })

const itemLines = (banner: WorkPackageBanner, options: BannerOptions): readonly string[] => {
  const pile = piles(banner)
  const { asked, others } = askedFirst(pile.ownerDo, options.asks)
  const given = (group: ItemGroup) => options.items.filter((item) => groupOf(item) === group)
  const runs = options.runs.map((run) => `${WORDS.robot} ${WORDS.do}${WORDS.join}${run}`)
  const deferred = (glyph: string, owner: boolean) =>
    options.deferred
      .filter((item) => (sessionHolder(`${glyph} ${WORDS.defer}${WORDS.join}${item}`) === WORDS.ownerHolder) === owner)
      .map((item) => `${glyph} ${WORDS.defer}${WORDS.join}${item}`)
  const groups: Readonly<Record<ItemGroup, readonly string[]>> = {
    '🤖 do': pileLines(WORDS.robot, [...runs, ...given('🤖 do')], pile.robotDo, options),
    '🤖 defer': pileLines(
      WORDS.robot,
      [...deferred(WORDS.robot, false), ...given('🤖 defer')],
      pile.robotDefer,
      options
    ),
    '👤 do': pileLines(
      WORDS.owner,
      [...asked.map((item) => fileItem(WORDS.owner, item, options)), ...given('👤 do')],
      others,
      options
    ),
    '👤 defer': pileLines(
      WORDS.owner,
      [...deferred(WORDS.owner, true), ...given('👤 defer')],
      pile.ownerDefer,
      options
    ),
    '⛔': [
      ...pile.blocked.map((item) => blockedItem(item, options)),
      ...options.stuck.map((item) => `${WORDS.blocked} ${item}`),
      ...given('⛔')
    ],
    '🅿️': [
      ...(banner.parked ? [`🅿️ ${plural(banner.parked, 'query', 'queries')} in the change documents`] : []),
      ...given('🅿️')
    ]
  }
  const release = banner.hold
    ? [banner.hold.kind === 'paused' ? `⏸️ ${banner.hold.release}, or \`resume\`` : '💤 a message arrives, or `resume`']
    : []
  const rest = options.items.filter((item) => groupOf(item) === undefined)
  return [...ITEM_GROUPS.flatMap((group) => groups[group]), ...release, ...rest].map((item) => `- ${item}`)
}

/** The meeting line, F8: each meeting by its id, then `· with` the others there, two or more joined by `, `. */
const meetingLine = (meetings: readonly WorkPackageMeeting[]): string =>
  `🤝 in ${meetings
    .map((meeting) => (meeting.with.length ? `${meeting.id} · with ${meeting.with.join(', ')}` : meeting.id))
    .join(', ')}`

/** The seat's thread line: named first where the roster names its actor, `🧵 <id>` for a seat with no role. */
const threadLine = (banner: WorkPackageBanner): string => {
  if (banner.glyph === null) return `🧵 ${banner.id}`
  const seat = `${banner.glyph} 🔑 ${banner.id}`
  return banner.name === null ? seat : `${banner.name} (${seat})`
}

/** The package's banner, F1 to F9, exactly as the `ki-coordination` standard lays it out. */
export const renderBanner = (banner: WorkPackageBanner, options: BannerOptions): string => {
  if (options.headingFor !== undefined && banner.state !== 'with-worker')
    throw new KiError('--heading-for applies only while the work is With worker', 2)
  const full = options.layout === 'full'
  const items = itemLines(banner, options)
  const blocks = [
    full && options.art ? renderArt(banner, options) : undefined,
    heading(banner, friendly(banner.since, options, true)),
    countsLine(banner),
    full ? roadmapLine(banner) : undefined,
    full ? packageLine(banner) : undefined,
    items.length ? items.join('\n') : undefined,
    options.headingFor === undefined ? undefined : `↪️ ${options.headingFor}`,
    options.meetings.length ? meetingLine(options.meetings) : undefined,
    threadLine(banner)
  ]
  return blocks.filter((block) => block !== undefined).join('\n\n')
}
