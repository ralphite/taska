// T821: "/" at the start of the box lists the skills (shared documents named /name), each with what it is for; the
// letters typed narrow the list (in order, apart too, as in Codex: "/pt" finds /proto) and stand out in the names; ↑↓ choose, ↵ or ⇥ (or a click) puts the skill's name and a space in the box, and
// what you write or say after it comes to the agents with the skill's text. Esc closes the list; a space, other words
// or none fitting show none.
import type { Meta, StoryObj } from '@storybook/react-vite'
import { Frames } from '../../stories/Frames'
import { boxAt } from '../../stories/boxFixtures'
import type { Skill } from '../../model/skills'

export default { title: 'UI/Input box/Writing/Skills' } satisfies Meta
type Story = StoryObj

const SKILLS: Skill[] = [
  { name: '/plan', what: 'Plan first; build once the user decides.' },
  { name: '/proto', what: 'Build a clickable prototype to show first; build it for real once the user picks.' },
  { name: '/qa', what: 'Answer the question; only answer, do nothing else.' },
  { name: '/why', what: 'Find out what is going on: explain the cause and propose fixes, without changing code.' },
]
const at = (text: string): Story => ({
  // the list is a card over the box, as Codex shows its commands: room above the box for it
  render: () => <Frames phoneWidth={393} deskWidth={720}>{(layout) => <div className="pt-56">{boxAt({ text }, layout === 'desk', { skills: SKILLS })}</div>}</Frames>,
})

/** the first is chosen: ↵ takes it */
export const SlashTyped: Story = { ...at('/'), name: '"/" typed: the skills' }
export const LettersNarrowIt: Story = { ...at('/p'), name: '"/p": the skills it fits, its letters standing out' }
/** as in Codex: the letters in order, not only at the start */
export const LettersApart: Story = { ...at('/pt'), name: '"/pt": letters apart still find /proto' }
/** the list is gone; the words after it are the question */
export const Picked: Story = { ...at('/qa '), name: 'Picked: its name and a space' }
export const NoneFits: Story = { ...at('/x'), name: 'None fits: no list' }
export const NotAtTheStart: Story = { ...at('what does /qa do'), name: 'Not at the start: no list' }

/** T834 r1438: + opens a card: the ways to add files first, each its own row (the phone: Camera, Photos, Files; the
 * desktop: Files), the skills under them; picking one puts its name in the box, as "/" does. Without skills, + adds
 * files at once, as before. */
export const PlusTapped: Story = {
  render: () => <Frames phoneWidth={393} deskWidth={720}>{(layout) => <div className="pt-[28rem]">{boxAt({ text: '' }, layout === 'desk', { skills: SKILLS, addOpen: true })}</div>}</Frames>,
  name: '+ tapped: files, then the skills',
}
