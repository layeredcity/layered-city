// The About tab, as an FAQ. Each entry is a question and a one-paragraph answer.
// `report: true` puts the Report a problem form under that answer.
// {cities} is replaced with the live number of cities.
// `tip: true` adds the tip button under that answer. The entry stays hidden
// until TIP_URL is set (a Ko-fi or Buy Me a Coffee page).
export const TIP_URL = 'https://ko-fi.com/layeredcity'

export default [
  {
    heading: 'What is Layered City?',
    paragraphs: [
      'Layered City is a companion to a guidebook, not a replacement for one. A guidebook tells you where to go, where to eat, and when things are open. Layered City adds what guidebooks tend to leave out: the history, stories, and character of a place. Each city is built from things other people made: podcast episodes, short videos, films, books, songs, and audio walking tours. Each one is pinned to the place it’s about.',
    ],
  },
  {
    heading: 'How should I use it?',
    paragraphs: [
      'Alongside a guidebook. Let the guidebook inform how you plan your days, and use Layered City to get more out of them. Read a novel set in the city before you go. Listen to an episode about a building while you stand in front of it. Take a walking tour on a quiet morning.',
    ],
  },
  {
    heading: 'Who makes it?',
    paragraphs: [
      'Ryan Nee. I was born in Denver, and I live in Minneapolis. I’ve traveled to more than 70 countries, and I care about helping people enjoy the richness and complexity of the places they visit.',
    ],
  },
  {
    heading: 'Why did you make it?',
    paragraphs: [
      'It started with podcasts. I’d hear an episode of 99% Invisible, a podcast about design and architecture, about a place I’d visited months earlier. Each time, I wished I’d known about it before the trip, or better yet, while I was there. In 2020 I spent ten months building an iPhone app that pinned podcast episodes to places. Then I started a new job, and the project went on the shelf. Five years later, AI coding tools made it possible to pick it back up, and I’d had plenty of time to think about what it should become.',
    ],
  },
  {
    heading: 'What gets left out?',
    paragraphs: [
      'Restaurant reviews, must-see lists, and advice on what to visit. Guidebooks already do that well, and I don’t want to repeat them. I also leave out most content made for travelers, like top-ten lists, vlogs, and “hidden gems” that hundreds of online influencers are talking about. I’d rather send you to a historian on a podcast, or a ten-minute film about one painting, than tell you where to get brunch.',
    ],
  },
  {
    heading: 'What does this have to do with overtourism?',
    paragraphs: [
      'I worry about overtourism. I don’t think the people who live in popular cities hate tourism itself. They dislike certain kinds of tourists: ones with little interest in where they are, ones who see the top five sights and leave, and ones who intrude on a culture without learning much about it. Taking a quiet walking tour, reading a book about the place, listening to a podcast, or learning a few words of the language makes you a better guest. It won’t end overtourism, but it means your visit is easier on the place and the people who live there.',
    ],
  },
  {
    heading: 'How are things chosen?',
    paragraphs: [
      'With a point of view, on purpose. Some of it follows my own interests, like architecture, design, and how cities are planned. I try to reach past them, though, and to include voices that reflect who actually lives in each city.',
    ],
  },
  {
    heading: 'Is any of it sponsored?',
    paragraphs: [
      'No. I have no deals with the people who made any of it. Everything links back to the original, so if you like something, the people who made it benefit.',
    ],
  },
  {
    heading: 'Is Layered City a business?',
    paragraphs: [
      'No. When I first built it in 2020, I hoped it would become one. This time I’m making it for myself. It covers what I want to know when I visit a place. I travel a lot, so I suspect other travelers will find it useful too. That would be great, but wide appeal isn’t the goal.',
    ],
  },
  {
    heading: 'Can I support it?',
    paragraphs: [
      'Yes, if you’d like to. Layered City is free, has no ads, and will stay that way. If it made a trip better, you can leave a small tip. It helps cover the services that run it, like the maps and the narration.',
    ],
    tip: true,
  },
  {
    heading: 'What are threads?',
    paragraphs: [
      'A thread follows one subject, like a painter, a kind of music, or a pivotal year, across several cities. Each one is narrated, so you can read it or listen to it.',
    ],
  },
  {
    heading: 'What else is here besides media?',
    paragraphs: [
      'A few sections are about being a good guest: a handful of words so you can be polite in the local language, dishes worth trying, and landmarks with the stories attached.',
    ],
  },
  {
    heading: 'Why only Europe?',
    paragraphs: [
      'Layered City covers {cities} European cities so far. Europe because it interests me most, and because a project like this needs edges.',
    ],
  },
  {
    heading: 'How is AI involved?',
    paragraphs: [
      'I wrote every description on the site before 2025. Since then, Claude, an AI model made by Anthropic, has written the rest with coaching and editing from me, including the threads. Claude and I have both done the research to find what’s included. The food illustrations were made with ChatGPT, OpenAI’s AI tool, with a lot of direction from me. Claude also compiles the weekly Events lists from venues’ own listings. Claude also translated the phrases in Words. The thread narration and the pronunciations in Words use AI voices from ElevenLabs. Claude also helped write the code that runs the site. The photos are real: either mine or from Wikimedia Commons, with a credit on each one.',
    ],
  },
  {
    heading: 'How are facts checked?',
    paragraphs: [
      'Before a new city goes up, a script checks each item against its source. It confirms each video’s title, channel, and length on YouTube, each podcast episode in Apple’s podcast directory, each film by its IMDb listing, and each book by its ISBN. Once a month, every link on the site is checked to make sure it still works. Each month, Claude also takes a few threads and cities that are next in line and checks their facts, like names, dates, and places, against published sources. Errors in threads are corrected, and anything else goes to me to fix. Over about a year, that covers everything on the site. No check catches everything, though. If you spot a mistake, please tell me with the form below or the “Report a problem” link under any story.',
    ],
    report: true,
  },
]
