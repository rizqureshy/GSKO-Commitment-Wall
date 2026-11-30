/* Global Field Kick Off — the few things an organiser may want to change. Used by the wall, the entry page and
   the review page. Nothing here is secret. */
window.AC = window.AC || {};
AC.CONFIG = {
  event: 'Global Field Kick Off',

  /* PLACEHOLDER LIST. Replace with the real verticals, in the order they should run along the stream.
     An entry whose vertical is not on this list still appears; it is added to the end. */
  verticals: [
    'Financial Services',
    'Cloud & IT Services',
    'Network',
    'Content & Digital Media',
    'Enterprise',
    'Public Sector'
  ],

  nameMax: 40,          // characters
  commitmentMax: 180,   // characters; longer text does not read well on the big screen

  /* Shown above the button on the entry page. */
  consent: 'Your name, photo and commitment will be shown on screen at Global Field Kick Off and deleted after the event.'
};
