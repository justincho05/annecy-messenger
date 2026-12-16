// The org chart, recipient picker and Node notification handler share one hierarchy.
const directoryModel = (() => {
  const positions=[['대표이사'],['대표이사','실장']];
  const departments=[...positions,...['경영지원팀','구매팀','브랜드운영팀','물류팀','해외영업1팀','해외영업2팀','해외영업3팀','폴란드지사','베트남지사','러시아지사'].map(n=>[...positions[1],n]),['관리계정']];
  function model(data, missingLabel) {
    const root = {id:'root', name:data.company, children:[], people:[], path:[]}, nodes = new Map([['root',root]]);
    const positions = new Set((data.positions || []).map(path=>JSON.stringify(path)));
    function ensure(path) {
      let parent = root;
      for (let i = 1; i <= path.length; i++) {
        const part = path.slice(0,i), id = JSON.stringify(part);
        if (!nodes.has(id)) { const node = {id, name:part.at(-1), path:part, children:[], people:[], parent}; nodes.set(id,node); parent.children.push(node); }
        parent = nodes.get(id);
      }
      return parent;
    }
    for (const path of data.departments) ensure(path);
    for (const person of data.items) {
      const dept = (person.department || '').trim();
      let node;
      if (!dept) {
        if (!nodes.has('unassigned')) { const missing = {id:'unassigned',name:missingLabel,path:[],children:[],people:[],parent:root}; nodes.set('unassigned',missing); root.children.push(missing); }
        node = nodes.get('unassigned');
      } else {
        const known = data.departments.find(path => path.at(-1) === dept || path.join(' / ') === dept);
        node = ensure(known || dept.split('/').map(s=>s.trim()).filter(Boolean).slice(0,8));
      }
      // Individual positions list their own occupant; only departments roll up descendants.
      for (let parent = node; parent; parent = parent.parent) if (parent === node || !positions.has(parent.id)) parent.people.push(person);
    }
    return {root,nodes,positions};
  }

  function targets(items) {
    const {nodes, positions: roles} = model({items, departments, positions});
    const teams = new Map();
    const excluded = new Set();
    for (const node of nodes.values()) {
      if (!node.path.length) continue;
      if (roles.has(node.id)) {
        for (const person of node.people) excluded.add(person);
        continue;
      }
      teams.set(node.name, node.people);
    }
    const titles = new Set(['대표', '대표님', '대표이사', '실장', '실장님']);
    const eligible = items.filter(person => !excluded.has(person) &&
      !titles.has(person.job?.trim()) && !titles.has(person.department?.trim()));
    const allowed = new Set(eligible);
    for (const [name, members] of teams) {
      if (titles.has(name)) teams.delete(name);
      else teams.set(name, members.filter(person => allowed.has(person)));
    }
    return {teams, eligible};
  }
  return {positions, departments, model, targets};
})();
if (typeof module !== 'undefined') module.exports = directoryModel;
