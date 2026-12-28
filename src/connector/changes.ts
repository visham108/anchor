import { z } from 'zod'
import { CATEGORIES, DEFAULT_ACTIVITIES, type Activity, type CategoryKey, type Config } from '../lib/types'
import { formatDay } from '../lib/date'
import { JAPA_ID } from '../lib/day'
import { addTag, dropTag, extractTags } from '../lib/journal'
import { LIMITS, isUuid, safeTags } from '../lib/limits'
import { Refused, type Note, type RecordView } from './record'
import { APP, Say, WEEKDAYS, boxOf, tool, type Ctx, type Tool } from './kit'

/** Notes, boxes and settings as they can be changed by hand, and putting back what an app changed. */

const AGAIN = 3

async function noteOf(id: string, ctx: Ctx): Promise<Note> {
  const [n] = isUuid(id) ? await ctx.db.notes({ id }) : []
  if (!n) throw new Say('There is no note with that id. Find it with search_journal. Nothing was changed.')
  return n
}

const about = (n: Note) => ({ id: n.id, date: n.date, title: n.title || null, begins: n.body.slice(0, 80) })

const CATEGORY_NAMES = Object.values(CATEGORIES) as [string, ...string[]]
const categoryKey = (name: string) => (Object.keys(CATEGORIES) as CategoryKey[]).find((k) => CATEGORIES[k] === name)!

const boxSaid = (a: Activity, place: number) => ({
  box: a.name, about: a.description, category: CATEGORIES[a.category], switched_on: a.enabled, place,
  ...(a.id === JAPA_ID ? { minimum: 'the rounds target' } : { minimum_minutes_work_day: a.minWork, minimum_minutes_other_day: a.minOff }),
})

/** Saves the boxes that differ, or all of them the first time any is kept. */
async function keepBoxes(ctx: Ctx, r: RecordView, next: Activity[]) {
  const held = new Map(r.activities.map((a) => [a.id, JSON.stringify(a)]))
  const changed = r.boxesKept ? next.filter((a) => held.get(a.id) !== JSON.stringify(a)) : next
  if (!changed.length) return { saved: true, note: 'It was already so.' }
  return { saved: true, undo_id: await ctx.db.saveBoxes(changed) }
}

const THEMES = { match_device: 'system', light: 'light', dark: 'dark' } as const
const BASES = { whole_day: 'day', waking_hours: 'waking' } as const
const nameOf = <T extends Record<string, string>>(o: T, v: string) => Object.keys(o).find((k) => o[k] === v) ?? v

async function settingsSaid(ctx: Ctx, c: Config) {
  const rem = await ctx.db.reminder()
  return {
    service_counted_as: c.devoteeType,
    japa_rounds_target: c.japaRoundsTarget,
    japa_rounds_target_on_ekadasi: c.japaEkadasiRounds,
    minutes_per_round: c.minutesPerRound,
    arati_minutes: c.aratiMinutes,
    immersion_measured_against: nameOf(BASES, c.immersionBasis),
    non_work_weekdays: c.offDays.map((d) => WEEKDAYS[d]),
    mark_ekadasi_automatically: c.autoEkadasi,
    theme: nameOf(THEMES, c.theme),
    reminder: rem
      ? { on: rem.enabled, hour: rem.hour, devices: rem.devices }
      : 'Not set up. It is turned on in Anchor, under Settings, on the phone or computer that should get it.',
  }
}

const said = (what: string, key: string) =>
  what === 'day' ? `the day ${key}` : what === 'note' ? 'a journal note' : what === 'boxes' ? 'the boxes' : 'the settings'

export const CHANGE_TOOLS: Tool[] = [
  tool({
    name: 'change_journal_note',
    title: 'Change a journal note',
    description: 'Changes one existing note: its words, title, tags, mood or pin. Read the whole note with get_journal_note first. To add to a note use add_text; text replaces everything it says. Only when the person asks for that note to be changed.',
    needs: 'edit_notes',
    writes: true,
    replaces: true,
    input: {
      id: z.string().describe('The note\'s id, from search_journal.'),
      add_text: z.string().max(LIMITS.body).optional().describe('Words to add at the end, as a new paragraph.'),
      text: z.string().min(1).max(LIMITS.body).optional().describe('The whole new text, in place of the old.'),
      title: z.string().max(LIMITS.title).optional().describe('The new title. An empty title takes it off.'),
      add_tags: z.array(z.string()).max(LIMITS.tags).optional().describe('Tags to add, without the #.'),
      remove_tags: z.array(z.string()).max(LIMITS.tags).optional().describe('Tags to take off, without the #.'),
      mood: z.number().int().min(0).max(5).optional().describe('Mood from 1 (low) to 5 (high). 0 takes it off.'),
      pinned: z.boolean().optional().describe('True keeps the note at the top of the journal.'),
    },
    run: async (a, ctx) => {
      const { id, ...given } = a
      if (!Object.values(given).some((v) => v != null)) throw new Say('Nothing to change was given, so nothing was changed.')
      if (a.text != null && a.add_text != null) throw new Say('Give text or add_text, not both. Nothing was changed.')
      for (let attempt = 1; ; attempt++) {
        const n = await noteOf(id, ctx)
        let body = a.text ?? n.body
        if (a.add_text != null) body = [n.body.trimEnd(), a.add_text].filter(Boolean).join('\n\n')
        for (const t of a.remove_tags ?? []) body = dropTag(body, t.trim())
        for (const t of a.add_tags ?? []) body = addTag(body, t.trim().replace(/\s+/g, '-')).trimEnd()
        if (body.length > LIMITS.body) throw new Say('The note would be longer than a note can be. Nothing was changed.')
        const change = {
          ...(body !== n.body ? { body, tags: safeTags(extractTags(body)) } : {}),
          ...(a.title != null && a.title !== n.title ? { title: a.title } : {}),
          ...(a.mood != null && (a.mood || null) !== n.mood ? { mood: a.mood || null } : {}),
          ...(a.pinned != null && a.pinned !== n.pinned ? { pinned: a.pinned } : {}),
        }
        if (!Object.keys(change).length) return { saved: true, note: 'It was already so.', id }
        try {
          return { saved: true, undo_id: await ctx.db.saveNote(id, change, n.changed_at), id, changed: Object.keys(change), link: `${APP}#/journal/${id}` }
        } catch (e) {
          if (!(e instanceof Refused && e.status === 409) || attempt >= AGAIN) throw e
        }
      }
    },
  }),
  tool({
    name: 'delete_journal_note',
    title: 'Delete a journal note',
    description: 'Deletes one note, with its attachments. Only when the person has clearly asked for that note to be deleted: if there is any doubt which note they mean, ask first. It can be put back for 30 days with undo_change.',
    needs: 'edit_notes',
    writes: true,
    replaces: true,
    input: { id: z.string().describe('The note\'s id, from search_journal.') },
    run: async ({ id }, ctx) => {
      const n = await noteOf(id, ctx)
      return { deleted: true, undo_id: await ctx.db.deleteNote(id), note: about(n), can_be_put_back_for_days: 30 }
    },
  }),
  tool({
    name: 'change_box',
    title: 'Change a time box',
    description: 'Changes one time box: its name, description, category, daily minimums, place in the list, or whether it is used at all. Minimums apply to every day, past ones too. Boxes cannot be made or removed, only switched off.',
    needs: 'can_set',
    writes: true,
    idempotent: true,
    input: {
      box: z.string().describe('The box to change, by its present name.'),
      switched_on: z.boolean().optional().describe('False puts the box away; its time stays in the record.'),
      name: z.string().trim().min(1).max(200).optional().describe('A new name.'),
      description: z.string().max(1000).optional().describe('A new description.'),
      category: z.enum(CATEGORY_NAMES).optional().describe('The category it belongs to.'),
      minimum_minutes_work_day: z.number().int().min(0).max(LIMITS.boxMinutes).optional().describe('Minutes asked for on a work day.'),
      minimum_minutes_other_day: z.number().int().min(0).max(LIMITS.boxMinutes).optional().describe('Minutes asked for on a non-work day.'),
      place: z.number().int().min(1).max(60).optional().describe('Where it stands in the list; 1 is first.'),
    },
    run: async ({ box, place, ...a }, ctx) => {
      if (![place, ...Object.values(a)].some((v) => v != null)) throw new Say('Nothing to change was given, so nothing was changed.')
      const r = await ctx.record()
      const was = boxOf(box, r.activities, true)
      if (was.id === JAPA_ID && (a.minimum_minutes_work_day != null || a.minimum_minutes_other_day != null)) {
        throw new Say('Japa\'s minimum comes from the rounds target and the minutes a round. Change those with change_settings. Nothing was changed.')
      }
      const now: Activity = {
        ...was, name: a.name ?? was.name, description: a.description ?? was.description, enabled: a.switched_on ?? was.enabled,
        category: a.category ? categoryKey(a.category) : was.category,
        minWork: a.minimum_minutes_work_day ?? was.minWork, minOff: a.minimum_minutes_other_day ?? was.minOff,
      }
      let next = r.activities.map((x) => (x.id === was.id ? now : x))
      if (place != null) {
        next = next.filter((x) => x.id !== was.id)
        next.splice(place - 1, 0, now)
        next = next.map((x, i) => ({ ...x, position: i + 1 }))
      }
      const at = (list: Activity[]) => list.findIndex((x) => x.id === was.id) + 1
      return { ...(await keepBoxes(ctx, r, next)), was: boxSaid(was, at(r.activities)), now: boxSaid(now, at(next)) }
    },
  }),
  tool({
    name: 'restore_original_boxes',
    title: 'Restore the original boxes',
    description: 'Puts every original box back to its first name, description, category, minimums and place. Logged time is not touched. Only when the person asks for exactly this.',
    needs: 'can_set',
    writes: true,
    idempotent: true,
    replaces: true,
    input: {},
    run: async (_a, ctx) => {
      const r = await ctx.record()
      const first = new Set(DEFAULT_ACTIVITIES.map((a) => a.id))
      const others = r.activities.filter((a) => !first.has(a.id)).map((a, i) => ({ ...a, position: DEFAULT_ACTIVITIES.length + 1 + i }))
      return { ...(await keepBoxes(ctx, r, [...DEFAULT_ACTIVITIES, ...others])), boxes: DEFAULT_ACTIVITIES.map((a) => a.name) }
    },
  }),
  tool({
    name: 'get_settings',
    title: 'See the settings',
    description: 'How Anchor is set: round targets and pace, how service and immersion are counted, which weekdays are non-work days, automatic Ekādaśī, the theme and the daily reminder. The boxes are in list_boxes.',
    needs: 'see_figures',
    writes: false,
    input: {},
    run: async (_a, ctx) => settingsSaid(ctx, (await ctx.record()).config),
  }),
  tool({
    name: 'change_settings',
    title: 'Change the settings',
    description: 'Changes how Anchor is set. Give only what is to change. Targets and how things are counted apply to every day, past ones too, so scores already seen can move.',
    needs: 'can_set',
    writes: true,
    idempotent: true,
    input: {
      service_counted_as: z.enum(['temple', 'grhastha']).optional().describe('temple is asked for six hours of service for a full score, grhastha for one.'),
      japa_rounds_target: z.number().int().min(1).max(200).optional().describe('Rounds that score 100 on a regular day.'),
      japa_rounds_target_on_ekadasi: z.number().int().min(1).max(200).optional().describe('Rounds that score 100 on Ekādaśī.'),
      minutes_per_round: z.number().min(1).max(60).optional().describe('How long one round takes, such as 7.5.'),
      arati_minutes: z.number().int().min(0).max(900).optional().describe('Minutes that attending Maṅgala Ārati puts in the Ārati box.'),
      immersion_measured_against: z.enum(['whole_day', 'waking_hours']).optional().describe('What immersion is a share of.'),
      non_work_weekdays: z.array(z.enum(WEEKDAYS)).max(7).optional().describe('The full list of weekdays that are non-work days. An empty list means none.'),
      mark_ekadasi_automatically: z.boolean().optional().describe('Whether the calendar marks Ekādaśī days.'),
      theme: z.enum(['match_device', 'light', 'dark']).optional().describe('How the app looks.'),
      reminder_on: z.boolean().optional().describe('Whether the daily reminder about unmarked days is sent.'),
      reminder_hour: z.number().int().min(0).max(23).optional().describe('The hour it is sent, 0 to 23, by the person\'s own clock.'),
    },
    run: async ({ reminder_on, reminder_hour, ...a }, ctx) => {
      const { config } = await ctx.record()
      const want: Partial<Config> = {
        devoteeType: a.service_counted_as, japaRoundsTarget: a.japa_rounds_target, japaEkadasiRounds: a.japa_rounds_target_on_ekadasi,
        minutesPerRound: a.minutes_per_round == null ? undefined : Math.round(a.minutes_per_round * 100) / 100, aratiMinutes: a.arati_minutes,
        immersionBasis: a.immersion_measured_against && BASES[a.immersion_measured_against],
        offDays: a.non_work_weekdays && [...new Set(a.non_work_weekdays)].map((d) => WEEKDAYS.indexOf(d)).sort(),
        autoEkadasi: a.mark_ekadasi_automatically, theme: a.theme && THEMES[a.theme],
      }
      const given = Object.fromEntries(Object.entries(want).filter(([, v]) => v !== undefined)) as Partial<Config>
      const reminding = reminder_on != null || reminder_hour != null
      if (!Object.keys(given).length && !reminding) throw new Say('Nothing to change was given, so nothing was changed.')
      if (reminding && !(await ctx.db.reminder())) {
        throw new Say('The reminder has not been set up yet. The person turns it on in Anchor, under Settings, on the phone or computer that should get it. Nothing was changed.')
      }
      const change = Object.fromEntries(Object.entries(given).filter(([k, v]) => JSON.stringify(config[k as keyof Config]) !== JSON.stringify(v))) as Partial<Config>
      const undo_id = Object.keys(change).length ? await ctx.db.saveSettings(change) : undefined
      if (reminding) await ctx.db.reminder({ enabled: reminder_on, hour: reminder_hour })
      return {
        saved: true, ...(undo_id ? { undo_id } : {}), settings: await settingsSaid(ctx, { ...config, ...change }),
        ...(reminding ? { note: 'The reminder is not part of undo_change; set it back here if needed.' } : {}),
      }
    },
  }),
  tool({
    name: 'list_recent_changes',
    title: 'See what AI apps changed',
    description: 'What was changed through connected AI apps in the last 30 days, newest first, with the undo_id that puts each one back. Changes made by hand in Anchor are not listed.',
    needs: 'any_change',
    writes: false,
    input: { limit: z.number().int().min(1).max(50).optional().describe('How many at most. 10 when left out.') },
    run: async ({ limit }, ctx) => {
      const [list, { config }] = await Promise.all([ctx.db.history(limit ?? 10), ctx.record()])
      const when = new Intl.DateTimeFormat('en-GB', { timeZone: config.timezone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      return {
        count: list.length,
        changes: list.map((c) => ({
          undo_id: c.id, when: when.format(new Date(c.at)), through: c.app,
          what: `${c.deleted ? 'Deleted' : c.added ? 'Added' : 'Changed'} ${said(c.what, c.key)}`,
          ...(c.what === 'note' ? { note_id: c.key } : {}),
        })),
      }
    },
  }),
  tool({
    name: 'undo_change',
    title: 'Undo a change',
    description: 'Puts back what one change made through an AI app replaced or deleted, by its undo_id. It is refused when the same thing has been changed again since, so undo several changes newest first.',
    needs: 'any_change',
    writes: true,
    input: { undo_id: z.string().describe('The undo_id a change answered with, or one from list_recent_changes.') },
    run: async ({ undo_id }, ctx) => {
      if (!isUuid(undo_id)) throw new Say('That is not an undo_id. Find it with list_recent_changes.')
      try {
        const { what, key } = await ctx.db.undo(undo_id)
        return { undone: true, what: what === 'day' ? `${formatDay(key, { weekday: 'long' })} is as it was before that change` : `${said(what, key)} went back to before that change` }
      } catch (e) {
        if (e instanceof Refused && e.status === 404) throw new Say('There is no such change to undo. It may have been undone already, or be more than 30 days old.')
        if (e instanceof Refused && e.status === 409) throw new Say('It has been changed again since, so undoing this would take that away too. Nothing was changed. Undo the later change first, or put it right by hand.')
        throw e
      }
    },
  }),
]
