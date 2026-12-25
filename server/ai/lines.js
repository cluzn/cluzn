/**
 * Cuts a stream into its lines. The last one counts only when the stream says that it is complete.
 *
 * @param {AsyncIterable<Uint8Array>} stream
 * @param {number} [longest] characters. A line without an end must not fill the memory.
 */
export async function* readLines(stream, longest = 1_000_000) {
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of stream) {
    rest += decoder.decode(chunk, { stream: true });
    const lines = rest.split('\n');
    rest = lines.pop() ?? '';
    if (rest.length > longest) throw new Error('A line of the stream is too long.');
    for (const line of lines) if (line.trim() !== '') yield line;
  }
  if (rest.trim() !== '') yield rest;
}
