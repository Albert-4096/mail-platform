const PREFIX_RE = /^(re|fwd?|fw):\s*/i;

export function stripSubjectPrefixes(subject: string): string {
  let current = subject.trim();
  let previous: string;
  do {
    previous = current;
    current = current.replace(PREFIX_RE, "");
  } while (current !== previous);
  return current.trim();
}

export function replySubject(subject: string): string {
  return `Re: ${stripSubjectPrefixes(subject)}`;
}

export function forwardSubject(subject: string): string {
  return `Fwd: ${stripSubjectPrefixes(subject)}`;
}
