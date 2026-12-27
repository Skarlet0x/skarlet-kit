// Which type of app a request starts, and where the checklist and the cheat sheet for that type are.
// The files are skills/app-types/references/<type>.md; the todo hook names the fitting ones when the work starts.

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'skills', 'app-types');

export const APPS = {
  'browser-extension': /\b(?:(?:browser|chrome|firefox|edge|safari) (?:extensions?|add-?ons?|plug-?ins?))\b/i,
  game: /\b(?:(?:video|mobile|browser|web|puzzle|card|board|multiplayer|arcade|idle) ?games?|games?(?= (?:in|with|about|where|called|for)\b|\s*(?:[.,!?]|$))|platformer|roguelike)\b/i,
  'shop-booking': /\b(?:(?:online|web) ?(?:shop|store)s?|web ?shops?|shops?|e-?commerce|market ?places?|store ?fronts?|(?:booking|reservation|appointment|ticketing) (?:apps?|sites?|systems?|platforms?|pages?|tools?)|(?:for|to) (?:book|reserv)(?:e|ing)?)\b/i,
  'live-app': /\b(?:(?:chat|messenger|messaging|collaborat\w+|multi-?user|real-?time|live) (?:apps?|editors?|rooms?|boards?|docs?|documents?|dashboards?|white ?boards?)|white ?boards?|messengers?)\b/i,
  'ai-app': /\b(?:chat ?bots?|(?:ai|llm|gpt|claude)[- ](?:\w+ )?(?:apps?|assistants?|agents?|chats?|tools?|features?|search)|rag (?:apps?|systems?|pipelines?)|assistants?)\b/i,
  'mobile-app': /\b(?:(?:mobile|phone|android|ios|iphone|ipad|flutter|react native|capacitor) (?:apps?|applications?))\b/i,
  'desktop-app': /\b(?:(?:desktop|windows|mac(?:os)?|linux|electron|tauri|qt|pyside6?) (?:apps?|applications?|programs?|tools?))\b/i,
  'internal-tool': /\b(?:admin (?:panels?|areas?|tools?|dashboards?|uis?|interfaces?)|back ?offices?|internal (?:tools?|apps?|dashboards?)|crm|intranet)\b/i,
  'data-reporting': /\b(?:(?:data|etl|elt) (?:pipelines?|warehouses?)|etl|dashboards?|reporting (?:tools?|systems?|apps?))\b/i,
  'command-line': /\b(?:cli|command[- ]line (?:tools?|apps?|programs?)|(?:bash|shell|python|node|powershell|automation) scripts?|scripts?)\b/i,
  library: /\b(?:librar(?:y|ies)(?! (?:functions?|calls?|pages?|screens?)\b)|(?:npm|python|pypi|rust|node) packages?|sdks?|crates?)\b/i,
  'content-site': /\b(?:(?:landing|marketing|home) ?pages?|web ?sites?|blogs?|portfolios?|(?:docs|documentation|marketing|company|static|portfolio) sites?)\b/i,
  'api-service': /\b(?:(?:rest|graphql|web|public|json|http) apis?|apis?(?! (?:keys?|routes?|calls?|clients?|end-?points?)\b)|micro-?services?|back-?ends?|web services?)\b/i,
  'web-app': /\b(?:web ?(?:apps?|applications?)|saas|full-?stack|portals?)\b/i,
};

// Reason: more than two files is reading instead of building.
const MAX_APPS = 2;
const ANY_APP = /\b(?:apps?|applications?)\b/i;

// What is being made stands right after the verb. Reason: "create a button in the shop" makes a button, not a shop.
const MADE = /(?<!\b(?:the|this|our|your|a) )\b(?:build|create|make(?! (?:the|this|our|my)\b)|develop|design|plan|scaffold|write|start|set ?up|launch)\b((?:(?!\b(?:in|on|to|of|from|with|that|when|into|via|for (?:the|our|my|this|your|each|all))\b(?! book| reserv))[^.!?\n]){1,100})/gi;

export function appsInRequest(text) {
  const made = [...text.matchAll(MADE)].map((m) => `${m[1].trim()}.`).join(' ');
  if (!made) return [];
  const found = Object.keys(APPS).filter((a) => APPS[a].test(made)).slice(0, MAX_APPS);
  return found.length || !ANY_APP.test(made) ? found : ['any'];
}

// The types a specification is about: the ones it names most often, at least twice.
export function appsInText(text) {
  const counts = Object.keys(APPS).map((a) => [a, (text.match(new RegExp(APPS[a].source, 'gi')) ?? []).length]);
  return counts.filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, MAX_APPS).map(([a]) => a);
}

export function appFile(app) {
  return path.normalize(app === 'any' ? path.join(SKILL, 'SKILL.md') : path.join(SKILL, 'references', `${app}.md`));
}
