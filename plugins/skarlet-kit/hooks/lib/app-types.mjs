// Which type of app a request starts, and where the checklist and the cheat sheet for that type are.
// The files are skills/app-types/references/<type>.md; the todo hook names the fitting ones when the work starts.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'app-types');

export const APPS = {
  'browser-extension': /\b(?:(?:browser|chrome|firefox|edge|safari) (?:extensions?|add-?ons?|plug-?ins?))\b/i,
  game: /\b(?:(?:video|mobile|browser|web|puzzle|card|board|multiplayer|arcade|idle) ?games?|games?|platformers?|roguelike)\b/i,
  'shop-booking': /\b(?:(?:online|web) ?(?:shop|store)s?|web ?shops?|shops?|e-?commerce|market ?places?|store ?fronts?|(?:booking|reservation|appointment|ticketing) (?:apps?|sites?|systems?|platforms?|pages?|tools?)|(?:for|to) (?:book|reserv)(?:e|ing)?)\b/i,
  'live-app': /\b(?:(?:chat|messenger|messaging|collaborat\w+|multi-?user|real-?time|live) (?:apps?|applications?|editors?|rooms?|boards?|docs?|documents?|dashboards?|white ?boards?)|white ?boards?|messengers?)\b/i,
  'ai-app': /\b(?:chat ?bots?|(?:ai|llm|gpt|claude)[- ](?:\w+ )?(?:apps?|assistants?|agents?|chats?|tools?|features?|search)|rag (?:apps?|systems?|pipelines?)|assistants?)\b/i,
  'mobile-app': /\b(?:(?:mobile|phone|android|ios|iphone|ipad|flutter|expo|react native|capacitor) (?:apps?|applications?))\b/i,
  'desktop-app': /\b(?:(?:desktop|windows|mac(?:os)?|linux|electron|tauri|qt|pyside6?) (?:apps?|applications?|programs?|tools?))\b/i,
  'internal-tool': /\b(?:admin (?:panels?|areas?|tools?|dashboards?|uis?|interfaces?)|back ?offices?|internal (?:tools?|apps?|dashboards?)|crm|intranet)\b/i,
  'data-reporting': /\b(?:(?:data|etl|elt) (?:pipelines?|warehouses?)|etl|dashboards?|reporting (?:tools?|systems?|apps?))\b/i,
  'command-line': /\b(?:cli|command[- ]line (?:tools?|apps?|programs?)|(?:bash|shell|python|node|powershell|automation) scripts?)\b/i,
  library: /\b(?:librar(?:y|ies)|(?:npm|python|pypi|rust|node) packages?|sdks?|crates?)\b/i,
  'content-site': /\b(?:(?:landing|marketing|home) ?pages?|web ?sites?|blogs?|portfolios?|(?:docs|documentation|marketing|company|static|portfolio) sites?)\b/i,
  'api-service': /\b(?:(?:rest|graphql|web|public|json|http) apis?|apis?|mcp servers?|micro-?services?|back-?ends?|web services?)\b/i,
  'web-app': /\b(?:web ?(?:apps?|applications?)|saas|progressive web apps?|pwas?|portals?)\b/i,
};

// Reason: more than two files is reading instead of building.
const MAX_APPS = 2;
const MAX_STARTS = 20;
const ANY_APP = 'apps?|applications?';

// A request to make something: the verb opens a sentence or follows "please", "I want to". Reason: "it crashes when I create a blog" starts nothing.
const OPENER = "(?:^|[.!?:;,\\n]|\\b(?:please|(?:can|could|would|will) you|let'?s|let us|help me(?: to)?|(?:i|we)(?:'d| would) like(?: you)? to|(?:i|we) (?:want|need|have)(?: you)? to|how about we|is it possible to|go ahead and|first|then|now)\\b)[ \\t]*";
const VERB = '(?:build|create|make|develop|design|plan|scaffold|write|start|set ?up|launch|implement|add|prototype|generate|code|program)';
const WANTED = "(?:(?:i|we) (?:want|need)|(?:i|we)(?:'d| would) like|new (?:project|app|idea)[ \\t]*[:,-])";
const START = new RegExp(`${OPENER}(?:(?:please|now|then|also|just)[ \\t]+)?(?:${VERB}|${WANTED}(?![ \\t]*(?:you )?to\\b))[ \\t]+`, 'gi');

// What is made ends at the first of these. Its last word decides. Reason: "a blog post" is a post, "a button for the shop" a button.
const PHRASE_END = /[.,;:!?()"\n]|\s(?:-|–)\s|\b(?:for|with|without|that|where|which|who|whose|called|named|using|in|on|at|to|of|from|about|and|or|plus|but|by|via|into|when|while|so|as|like|if|the|this|these|those|your|based|inside|between|mit|für)\b/i;
const NEXT_THING = /^\s*(?:and|plus|,)\s+(?=an?\s)/i;
const FOR_BOOKING = /^\s*(?:for|to|where \w+ (?:can )?)\s*(?:book|reserv)/i;

const endsWith = (words, phrase) => new RegExp(`\\b(?:${words})\\s*$`, 'i').test(phrase);

export function appsInRequest(text) {
  const found = new Set();
  for (const start of [...text.matchAll(START)].slice(0, MAX_STARTS)) {
    let rest = text.slice(start.index + start[0].length, start.index + start[0].length + 200);
    for (let things = 0; things < 3; things++) {
      const end = PHRASE_END.exec(rest)?.index ?? rest.length;
      const phrase = rest.slice(0, end);
      const app = Object.keys(APPS).find((a) => endsWith(APPS[a].source, phrase)) ?? (endsWith(ANY_APP, phrase) ? 'any' : null);
      if (!app) break;
      rest = rest.slice(end);
      if (FOR_BOOKING.test(rest)) found.add('shop-booking');
      found.add(app);
      const next = NEXT_THING.exec(rest);
      if (!next) break;
      rest = rest.slice(next[0].length);
    }
  }
  const named = [...found].filter((a) => a !== 'any');
  return named.length ? named.slice(0, MAX_APPS) : [...found];
}

// "Build what docs/PRODUCT.md describes" is about the document as a whole; "add a row to docs/PLAN.md" is not.
const FROM_DOCUMENT = new RegExp(`${OPENER}(?:build|create|make|develop|implement|start|code|scaffold)[ \\t]+(?:me )?(?:what|everything|all of|it|this|(?:the|this|my|our) (?:[\\w-]+ )?(?:apps?|applications?|project|product|system|tool|site|website|game|shop|service|spec\\w*|plan)\\b|[\`"'@]?[\\w./\\\\-]+\\.(?:md|mdx|txt|rst|adoc)\\b)`, 'i');
// Reason: these describe a project that exists.
const RECORDS = /\b(?:architecture|decisions|sources|roadmap|todo)\.\w+/i;

export function buildsFromDocument(text) {
  return FROM_DOCUMENT.test(text) && !RECORDS.test(text);
}

// The types a specification is about: the ones it names most often, at least twice.
export function appsInText(text) {
  const counts = Object.keys(APPS).map((a) => [a, (text.match(new RegExp(APPS[a].source, 'gi')) ?? []).length]);
  return counts.filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, MAX_APPS).map(([a]) => a);
}

export function appFile(app) {
  return path.normalize(app === 'any' ? path.join(SKILL, 'SKILL.md') : path.join(SKILL, 'references', `${app}.md`));
}
