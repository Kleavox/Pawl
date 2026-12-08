const REGEX_MAY_START = "(,=:[!&|?{};+-*%<>~^";

function endOfString(text, at) {
  const quote = text[at];
  for (let next = at + 1; next < text.length; next += 1) {
    const char = text[next];
    if (char === "\\") next += 1;
    else if (char === quote) return next + 1;
    else if (char === "\n") return -1;
  }
  return -1;
}

function endOfRegex(text, at) {
  let inClass = false;
  for (let next = at + 1; next < text.length; next += 1) {
    const char = text[next];
    if (char === "\n") return -1;
    if (char === "\\") next += 1;
    else if (char === "[") inClass = true;
    else if (char === "]") inClass = false;
    else if (char === "/" && !inClass) return next + 1;
  }
  return -1;
}

function endOfTemplate(text, at) {
  for (let next = at + 1; next < text.length; next += 1) {
    const char = text[next];
    if (char === "\\") next += 1;
    else if (char === "`") return next + 1;
    else if (char === "$" && text[next + 1] === "{") {
      next = endOfBraces(text, next + 2) - 1;
    }
  }
  return text.length;
}

function isComment(text, at) {
  return text[at] === "/" && (text[at + 1] === "/" || text[at + 1] === "*");
}

function skipAtom(text, at, previous) {
  const char = text[at];
  if (isComment(text, at)) {
    if (text[at + 1] === "/") {
      const end = text.indexOf("\n", at);
      return end === -1 ? text.length : end;
    }
    const end = text.indexOf("*/", at + 2);
    return end === -1 ? text.length : end + 2;
  }
  if (char === '"' || char === "'") return endOfString(text, at);
  if (char === "`") return endOfTemplate(text, at);
  if (char === "/" && REGEX_MAY_START.includes(previous)) {
    return endOfRegex(text, at);
  }
  return -1;
}

function endOfBraces(text, from) {
  let depth = 1;
  let previous = "{";
  let at = from;
  while (at < text.length) {
    const end = skipAtom(text, at, previous);
    if (end !== -1) {
      if (!isComment(text, at)) previous = "a";
      at = end;
      continue;
    }
    const char = text[at];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return at + 1;
    }
    if (!/\s/u.test(char)) previous = char;
    at += 1;
  }
  return text.length;
}

export function callArguments(text, from) {
  const found = [];
  let depth = 1;
  let start = from;
  let previous = "(";
  let at = from;
  while (at < text.length) {
    const end = skipAtom(text, at, previous);
    if (end !== -1) {
      if (!isComment(text, at)) previous = "a";
      at = end;
      continue;
    }
    const char = text[at];
    if ("([{".includes(char)) depth += 1;
    else if (")]}".includes(char)) {
      depth -= 1;
      if (depth === 0) {
        found.push(text.slice(start, at));
        return found.map((each) => each.trim());
      }
    } else if (char === "," && depth === 1) {
      found.push(text.slice(start, at));
      start = at + 1;
    }
    if (!/\s/u.test(char)) previous = char;
    at += 1;
  }
  return found.map((each) => each.trim());
}
