(() => {
  const project = 'Sagatheror/oblachko';
  const api = `https://api.github.com/repos/${project}/releases/latest`;
  const site = `https://github.com/${project}/releases`;
  const stable = `https://raw.githubusercontent.com/${project}/stable/extension/manifest.json`;
  const valid = version => typeof version === 'string' &&
    /^(0|[1-9]\d{0,4})(\.(0|[1-9]\d{0,4})){2}$/.test(version) &&
    version.split('.').every(n => Number(n) <= 65535);
  function newer(a,b) {
    if (!valid(a) || !valid(b)) return false;
    const left = a.split('.').map(Number), right = b.split('.').map(Number);
    for (let i=0;i<3;i++) if (left[i]!==right[i]) return left[i]>right[i];
    return false;
  }
  function parse(release) {
    if (release?.draft || release?.prerelease || typeof release?.tag_name !== 'string' ||
        !release.tag_name.startsWith('v')) return null;
    const version = release.tag_name.slice(1);
    if (!valid(version) || !release.assets?.some(a=>a.name===`oblachko-${version}.zip` && a.state==='uploaded')) return null;
    return {version,notes:typeof release.body==='string' ? release.body.slice(0,800) : ''};
  }
  function offer(state,current) {
    if (!newer(state?.version,current)) return null;
    return {version:state.version, ready:state.local===state.version,
      notes:state.notes || '', url:`${site}/tag/v${state.version}`};
  }
  async function localVersion() {
    const response = await fetch(chrome.runtime.getURL('manifest.json'), {cache:'no-store'});
    if (!response.ok) return null;
    return (await response.json()).version;
  }
  globalThis.Releases = {api,site,stable,valid,newer,parse,offer,localVersion};
})();
