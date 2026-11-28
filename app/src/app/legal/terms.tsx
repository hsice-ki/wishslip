import { Legal } from '@/components/Legal';
import type { LegalSection } from '@/components/Legal';

const sections: LegalSection[] = [
  {
    heading: 'What Wishslip does',
    body: [
      'Wishslip lets you keep wish lists, share them by link, and mark gifts you plan to buy. There are no accounts. You do not buy anything through Wishslip.',
    ],
  },
  {
    heading: 'Your links',
    body: [
      'You are responsible for who gets your links. Anyone with an edit link can change or delete the list.',
      'If you lose both your device and your edit link, we cannot give you edit access again.',
    ],
  },
  {
    heading: 'Acceptable use',
    body: [
      'Do not post anything illegal, abusive or that infringes someone else’s rights. Do not put other people’s private information in a list. Do not overload or attack the service.',
      'We may remove lists that break these rules.',
    ],
  },
  {
    heading: 'Prices and shops',
    body: [
      'Titles, pictures and prices come from shop pages or from the list owner. They can be wrong or out of date. Check the shop before you buy. Shops are responsible for their own products.',
    ],
  },
  {
    heading: 'Expiry',
    body: [
      'A list without a date is deleted after 2 years without activity.',
      'An occasion list whose owner makes no choice within 30 days of the date has its unclaimed wishes moved to the main wishlist, and is then deleted.',
    ],
  },
  {
    heading: 'No guarantee',
    body: [
      'Wishslip is provided as it is. It may change, stop working or lose data. Spoiler protection is a best effort. To the extent the law allows, we are not liable for losses from using it. Your legal rights as a consumer are not affected.',
    ],
  },
  { heading: 'Contact', body: ['Questions about these terms: [CONTACT EMAIL].'] },
];

export default function Terms() {
  return <Legal title="Terms of Service" sections={sections} />;
}
