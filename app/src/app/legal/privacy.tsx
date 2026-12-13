import { Legal } from '@/components/Legal';
import type { LegalSection } from '@/components/Legal';

const sections: LegalSection[] = [
  {
    heading: 'What we store on our server',
    body: [
      'Your lists: title, kind of list, occasion, date, theme, and when the list was created, changed and last opened by its owner.',
      'Your wishes: link, title, picture address, shop name and icon address, price, note, and whether you starred it.',
      'Your first name, only if you give it. The same applies to the name someone adds when they claim a wish.',
      'Scrambled copies (hashes) of the secret keys that prove who may edit a list or undo a claim. We do not store the keys themselves.',
      'Your IP address is used to limit how many requests one connection can send. For hourly and daily limits we store only a scrambled form, and the daily clean-up removes it.',
      'Details read from a shop page when someone pastes its link. We keep these for about a day so the same page is not fetched again and again.',
    ],
  },
  {
    heading: 'What stays on your device',
    body: [
      'Your owner key, edit links, claim keys, the names of your lists, saved lists from friends, first name and theme choices. On the web they are kept in your browser. Clearing browser data removes them.',
    ],
  },
  {
    heading: 'Who can see your lists',
    body: [
      'Anyone with the share link can see a list and claim wishes. Anyone with the edit link can change it. Share links ask search engines not to index them.',
      'A list owner does not see claims before the occasion date. Claims on a main wishlist stay hidden from the owner. This protection can fail if the owner opens their share link in a browser that does not hold their edit link.',
    ],
  },
  {
    heading: 'How long we keep things',
    body: [
      'A main wishlist, and any list without a date, is deleted after 2 years without activity. Opening it as the owner counts as activity.',
      'After an occasion date passes, the owner chooses to move unclaimed wishes to their main wishlist, keep the list, or delete it. With no choice after 30 days, unclaimed wishes move automatically and the occasion list is deleted.',
    ],
  },
  {
    heading: 'No tracking and no ads',
    body: [
      'Wishslip has no analytics, no advertising and no tracking cookies. We do not sell your data.',
      'Wish pictures and shop icons load straight from the shop. The shop can see your IP address when they load, and has its own privacy policy. The same applies when you open a shop link.',
      'Our server runs on Cloudflare, which processes requests on our behalf.',
    ],
  },
  {
    heading: 'Contact',
    body: ['Questions, or a request to see or delete your data: [CONTACT EMAIL].'],
  },
];

export default function Privacy() {
  return <Legal title="Privacy Policy" sections={sections} />;
}
