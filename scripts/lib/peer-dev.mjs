/**
 * The peer/dev agreement rule, judged from a manifest rather than from a run.
 *
 * Split out of the checker for one reason: the thing this rule exists to prevent is *silently
 * passing*. A check that reads GitHub cannot be tested by breaking a local file — the checker sees
 * the pushed copy, so a local edit proves nothing. Keeping the decision pure means the failures can
 * be produced on purpose, which is the only way to know the rule has teeth.
 *
 * The rule is `peer and dev versions must agree`, with one deliberate exception: non-`dsh-` official
 * companion packages (`@deepseek-ai/cordis`, `@deepseek-ai/schemastery`, ...) may differ. For them the
 * peer range is the cross-host-line promise (a union), while dev is the single range for the host
 * line the repository verifies. pnpm resolves a union to the highest stable version, so a union in
 * dev would install the stable companion beside a host that needs the alpha line. Equality always
 * passes — a repository on one host line writes the same range in both places. When the two differ,
 * the companion's peer must be a union and its dev range must be covered by exactly one branch.
 */

/** Parse one `^x.y.z` / `~x.y.z` / exact version (optional prerelease) into [lower, upper). */
function boundsOf(range) {
  const match = /^([~^])?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u.exec(range.trim())
  if (match === null) return undefined
  const [op, x, y, z] = [match[1] ?? '', Number(match[2]), Number(match[3]), Number(match[4])]
  const pre = match[5] ?? ''
  const lower = `${x}.${y}.${z}${pre === '' ? '' : `-${pre}`}`
  let upper
  if (op === '~') upper = `${x}.${y + 1}.0-0`
  else if (op === '^' && x === 0 && y === 0) upper = `0.0.${z + 1}-0`
  else if (op === '^' && x === 0) upper = `0.${y + 1}.0-0`
  else if (op === '^') upper = `${x + 1}.0.0-0`
  else if (op === '' || op === '=') upper = `${x}.${y}.${z + 1}-0`
  else return undefined
  return { lower, upper, pre }
}

/** Order two versions: three numeric parts, then prerelease per SemVer. */
export function compareVersions(a, b) {
  const parse = (text) => {
    const [core = '', pre = ''] = text.split('-', 2)
    return { core: core.split('.').map(Number), pre: pre === '' ? [] : pre.split('.') }
  }
  const pa = parse(a)
  const pb = parse(b)
  for (let i = 0; i < 3; i += 1) {
    const d = (pa.core[i] ?? 0) - (pb.core[i] ?? 0)
    if (d !== 0) return d
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return 0
  if (pa.pre.length === 0) return 1
  if (pb.pre.length === 0) return -1
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i += 1) {
    const x = pa.pre[i]
    const y = pb.pre[i]
    if (x === undefined) return -1
    if (y === undefined) return 1
    if (x === y) continue
    const xn = /^\d+$/u.test(x)
    const yn = /^\d+$/u.test(y)
    if (xn && yn) return Number(x) - Number(y)
    if (xn !== yn) return xn ? -1 : 1
    return x < y ? -1 : 1
  }
  return 0
}

/** Whether `dev` is covered by the branch `branch` (SemVer prerelease tuple rule included). */
function coveredBy(dev, branch) {
  const d = boundsOf(dev)
  const b = boundsOf(branch)
  if (d === undefined || b === undefined) return false
  if (d.pre !== '') {
    const [dm, dp] = d.lower.split('-')
    const [bm, bp] = b.lower.split('-')
    if (bp === undefined || bm !== dm || dp === undefined) return false
  }
  return compareVersions(b.lower, d.lower) <= 0 && compareVersions(d.upper, b.upper) <= 0
}

/** How many branches of the peer union cover the dev range. */
export function coveringBranches(peer, dev) {
  return peer
    .split('||')
    .map((branch) => branch.trim())
    .filter((branch) => branch !== '')
    .filter((branch) => coveredBy(dev, branch)).length
}

/** Official packages that are not the host family: companions, where peer and dev may differ. */
export function isCompanion(name) {
  return name.startsWith('@deepseek-ai/') && !name.startsWith('@deepseek-ai/dsh-')
}

/**
 * @param manifest - the parsed package.json.
 * @returns the problems; empty means the rule holds.
 */
export function judgePeerDev(manifest) {
  const peers = manifest.peerDependencies ?? {}
  const devs = manifest.devDependencies ?? {}
  const problems = []
  for (const [name, peer] of Object.entries(peers)) {
    if (!devs[name]) {
      problems.push(`${name} is a peer but is not in devDependencies`)
      continue
    }
    if (devs[name] === peer) continue
    if (!isCompanion(name)) {
      problems.push(`${name}: peer "${peer}" but dev "${devs[name]}"`)
      continue
    }
    if (!peer.includes('||')) {
      problems.push(`${name}: companion peer "${peer}" must be a union of host lines`)
      continue
    }
    if (devs[name].includes('||')) {
      problems.push(`${name}: companion dev "${devs[name]}" must pin one host line, not a union`)
      continue
    }
    const covering = coveringBranches(peer, devs[name])
    if (covering !== 1) {
      problems.push(
        covering === 0
          ? `${name}: companion dev "${devs[name]}" is outside the peer union "${peer}"`
          : `${name}: companion dev "${devs[name]}" is covered by ${covering} branches of "${peer}" instead of exactly one`,
      )
    }
  }
  return problems
}
