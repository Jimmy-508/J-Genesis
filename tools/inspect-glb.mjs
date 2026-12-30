// GLB 2.0 structural inventory only. Does not validate buffers or deformation.
import {readFileSync} from 'node:fs'
try {
  const b=readFileSync(process.argv[2])
  const u=i=>b.readUInt32LE(i)
  if(b.length<20 || u(0)!==0x46546c67 || u(4)!==2 || u(8)!==b.length ||
    u(16)!==0x4e4f534a || u(12)%4 || u(12)>b.length-20) throw Error('GLB 標頭或 JSON 長度錯誤')
  const g=JSON.parse(b.toString('utf8',20,20+u(12)))
  const rows=[]
  for(const [node,n] of (g.nodes??[]).entries()){
    if(n.mesh==null) continue
    const mesh=g.meshes[n.mesh]
    const joints=g.skins?.[n.skin]?.joints??[]
    for(const [part,p] of mesh.primitives.entries()){
      const targets=(p.targets??[]).filter(t=>t.POSITION!=null).length
      const skin=!!joints.length && p.attributes.JOINTS_0!=null && p.attributes.WEIGHTS_0!=null
      rows.push({node,part,name:mesh.name,skin,joints:joints.length,targets,names:mesh.extras?.targetNames??[]})
    }
  }
  console.log(JSON.stringify(rows,null,2))
  if(!rows.some(r=>r.skin&&r.targets)){
    console.error('未找到同時包含蒙皮和位置變形的圖元，請人工檢查分件。')
    process.exitCode=2
  }
} catch(e){console.error(e.message);process.exitCode=1}
