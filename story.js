// Story, cast and dialog. All characters and events are fictional.
(() => {
  'use strict';

  window.GOLF_STORY = {
    // Strokes the rival posted on the final three holes. Match or beat it to win.
    rivalScore: 13,

    cast: {
      narrator: { name: '', color: '#b9b4d6' },
      wiger: {
        name: 'WIGER TOODS', color: '#ff9d2e',
        look: { skin: '#7a4a2e', top: '#ff7a1a', hat: '#16161c', hair: '#16110e', style: 'cap' },
      },
      dot: {
        name: 'COACH DOT', color: '#3df5ff',
        look: { skin: '#e2b592', top: '#2a8f86', hat: '#e9e4da', hair: '#d9d9de', style: 'visor' },
      },
      pratt: {
        name: 'OFFICER PRATT', color: '#a9b4ff',
        look: { skin: '#c68f63', top: '#3a4a8c', hat: '#27325e', hair: '#2a1d14', style: 'cap' },
      },
      chad: {
        name: 'CHAD STERLING III', color: '#ff5fd2',
        look: { skin: '#f3d2b8', top: '#f4f1ea', hat: '#ff5fd2', hair: '#e8c765', style: 'visor' },
      },
      announcer: {
        name: 'ANNOUNCER', color: '#ffe14d',
        look: { skin: '#a8754f', top: '#5a2a6e', hat: '#5a2a6e', hair: '#1c1512', style: 'none' },
      },
    },

    // Wiger's outfit changes as he comes up.
    outfits: ['#ff7a1a', '#3b3f52', '#e8b93a'],

    intro: [
      { who: 'narrator', text: 'Eighteen months ago, Wiger Toods ran the biggest underground mini-golf betting ring in the city, out of the back of a car wash.' },
      { who: 'narrator', text: 'He took every bet. He knew every angle. He never once swung a club himself. Then the cops kicked in the door.' },
      { who: 'pratt', text: "You're out, Toods. Parole terms: steady job, no betting, no trouble. Crusty Pines Municipal needs a groundskeeper. You start today." },
      { who: 'wiger', text: "A golf course. You're putting ME on a golf course. That's like sending a shark to the aquarium." },
      { who: 'dot', text: "You're the new mower guy? I'm Dot. Caddied for champions for thirty years. Go on, big talker. Hit one." },
      { who: 'wiger', text: "I ran this game for a decade. How hard can it be to hit a little ball?" },
      { who: 'dot', text: "...Kid. That was the worst swing I have ever seen, and I once caddied for a man with a broken arm. Come on. Let's see how deep this goes." },
    ],

    chapters: {
      0: { tag: 'CHAPTER 1', title: 'CRUSTY PINES MUNICIPAL', blurb: 'Fresh out. One rusty putter. Zero talent.' },
      3: { tag: 'CHAPTER 2', title: 'THE AFTER-HOURS LEAGUE', blurb: 'No bets. Just bragging rights, bad lighting and worse hazards.' },
      6: { tag: 'CHAPTER 3', title: 'THE STERLING CUP', blurb: 'Three holes. One smug champion. Everything on the line.' },
    },

    holes: [
      [
        { who: 'dot', text: "Drag back anywhere, let go to swing. See how the aim line shakes? That's your hands. We fix that at the range." },
        { who: 'wiger', text: "My hands are steady. It's the planet that's shaking." },
      ],
      [
        { who: 'wiger', text: "Why is the hole around a corner? Who built this?" },
        { who: 'dot', text: "Life goes around corners, kid. Bank it off that angled wall." },
      ],
      [
        { who: 'pratt', text: "Checking in, Toods. This counts as steady work only if you stop bouncing balls off my cruiser." },
        { who: 'wiger', text: "Tell your cruiser to stop standing in my fairway." },
      ],
      [
        { who: 'narrator', text: "Word gets around about the ex-con who can't putt but won't quit. The after-hours league under the overpass sends an invite." },
        { who: 'pratt', text: "No money changes hands. I'll be watching." },
        { who: 'wiger', text: "Those blades look sharp." },
        { who: 'dot', text: "Then don't hit them. Timing beats muscle." },
      ],
      [
        { who: 'wiger', text: "Dot. Is that real lava?" },
        { who: 'dot', text: "League has a big budget and no insurance. Stay on the bridge." },
      ],
      [
        { who: 'dot', text: "Ball goes in one ring and comes out the other. Don't ask me how. I carry bags, I don't do physics." },
        { who: 'wiger', text: "I used to take bets on this hole. Nobody ever made par. I'm about to." },
      ],
      [
        { who: 'chad', text: "They let the car wash guy in? Adorable. I shot thirteen on the final three. Try not to cry on my greens." },
        { who: 'wiger', text: "Thirteen. Remember that number. It's about to be second place." },
        { who: 'dot', text: "Lasers blink on a rhythm. Watch them, then go. And kid? Don't let him rent space in your head." },
      ],
      [
        { who: 'chad', text: "That's a black hole. It eats golf balls and dreams. Should feel familiar." },
        { who: 'dot', text: "Don't aim at it. Aim past it and let it bend you home." },
      ],
      [
        { who: 'dot', text: "Last hole. Everything you've learned, all at once. A year ago you couldn't hit the ball." },
        { who: 'wiger', text: "A year ago I was counting days on a wall. Today I'm counting strokes. Let's finish this." },
      ],
    ],

    win: [
      { who: 'announcer', text: "UNBELIEVABLE! The groundskeeper from Crusty Pines takes the Sterling Cup! Wiger Toods is your champion!" },
      { who: 'chad', text: "This is a clerical error. I'm calling my father." },
      { who: 'pratt', text: "For the record, I always believed in him. Put that in my file." },
      { who: 'dot', text: "Not terrible, kid." },
      { who: 'wiger', text: "From a cell to a cup. Told you. Baddest man to ever walk out of County." },
    ],

    lose: [
      { who: 'announcer', text: "Chad Sterling the Third holds on to the Sterling Cup. But what a run from the groundskeeper." },
      { who: 'chad', text: "Better luck never, car wash." },
      { who: 'dot', text: "Head up. A year ago you couldn't hit the ball. Today you scared a champion. Same time next season." },
      { who: 'wiger', text: "Next season he doesn't get to thirteen. Run it back." },
    ],

    quips: {
      shank: ['My bad.', 'Wind got it.', 'That was a practice one.', 'Club slipped.', 'Who moved the ball?'],
      lava: ["Ball's cooked.", 'That one stung.', 'Add it to my tab.'],
      laser: ['Zapped.', 'Okay, the lasers are real.'],
      void: ['Where does it even go?', 'Gone. Just gone.'],
      oob: ['Somebody get that.'],
      ace: ['Too easy.', 'Call the news.', 'Baddest man alive.'],
      good: ['Nasty.', "That's the new me.", 'Write that down, Dot.'],
      par: ['Respectable.', 'Getting there.'],
      bad: ['We keep that between us.', 'Still better than County.', 'Warm-up round.'],
      mercy: ["Let's never speak of this."],
    },

    coach: {
      broke: "No REP, no reps. Go earn some on the course.",
      some: "Pick what hurts most and fix it. One thing at a time.",
      rich: "Look at you, flush with REP. Spend it before it goes to your head.",
      maxed: "Nothing left to teach you. Don't tell anyone I said that.",
    },
  };
})();
