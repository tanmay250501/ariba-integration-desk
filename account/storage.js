function requireResult({data,error}) {
  if (error) throw error;
  return data;
}

export async function accountStorage(client, userId) {
  const table = () => client.from('ariba_account_data');
  const rows=[];
  for(let offset=0;;offset+=100) {
    const page=requireResult(await table().select('storage_key,payload,revision')
      .eq('owner_id',userId).order('storage_key').range(offset,offset+99));
    rows.push(...page);
    if(page.length<100) break;
  }
  const values = new Map(rows.map(row => [row.storage_key,row]));
  const pending = new Set();
  async function write(key, operation) {
    if (pending.has(key)) throw Error('A save is already in progress.');
    pending.add(key);
    try { return await operation(values.get(key)); }
    finally { pending.delete(key); }
  }
  const conflict = () => Error('This project changed in another tab or device. Reload before saving again.');
  return {
    getItem(key) { return values.has(key) ? JSON.stringify(values.get(key).payload) : null; },
    async setItem(key, value) {
      return write(key, async previous => {
        const payload = JSON.parse(value);
        let result;
        if(previous&&/^ariba-desk-(records-v2|transports-v1)(:[a-zA-Z0-9_-]+)?$/.test(key)&&Array.isArray(payload)&&Array.isArray(previous.payload)&&payload.length>previous.payload.length&&payload.length-previous.payload.length<=100&&previous.payload.every((r,i)=>JSON.stringify(r)===JSON.stringify(payload[i]))){
          const revision=requireResult(await client.rpc('desk_append',{storage_name:key,expected:previous.revision,additions:payload.slice(previous.payload.length)}));
          values.set(key,{...previous,payload,revision});return;
        }
        if(previous && /^ariba-desk-records-v2(?::[a-zA-Z0-9_-]+)?$/.test(key) && Array.isArray(payload) && payload.length===previous.payload.length){
          const changes=[];
          for(let i=0;i<payload.length;i++){
            if(payload[i].id!==previous.payload[i].id){changes.push(null);break}
            if(JSON.stringify(payload[i])!==JSON.stringify(previous.payload[i])) changes.push({index:i,item:payload[i]});
          }
          if(!changes.length)return;
          if(!changes.includes(null)&&changes.length<payload.length/2){
            const row=requireResult(await client.rpc('desk_work',{op:'patch',x:{project:key.split(':')[1]||'default',version:previous.revision,changes}}));
            values.set(key,{...previous,payload,revision:row.revision});return;
          }
        }
        if (previous) {
          result = await table().update({payload,revision:previous.revision + 1})
            .eq('owner_id',userId).eq('storage_key',key).eq('revision',previous.revision)
            .select('storage_key,revision').maybeSingle();
        } else {
          result = await table().insert({owner_id:userId,storage_key:key,payload})
            .select('storage_key,revision').single();
        }
        if (result.error?.code === '23505') throw conflict();
        const row = requireResult(result);
        if (!row) throw conflict();
        values.set(key,{...row,payload});
      });
    },
    async writeBackup(entries) {
      if(entries.some(([key])=>pending.has(key))) throw Error('Another save is already in progress.');
      const changes=entries.map(([key,value])=>({key,payload:JSON.parse(value),revision:values.get(key)?.revision??null}));
      entries.forEach(([key])=>pending.add(key));
      try {
        const saved=requireResult(await client.rpc('ariba_write_backup_rows',{changes}));
        saved.forEach(row=>values.set(row.storage_key,row));
      } finally {
        entries.forEach(([key])=>pending.delete(key));
      }
    },
    async deleteProject(projectId,itemsKey,requestsKey) {
      const listKey='ariba-desk-projects-v1';
      const selectionKey='ariba-desk-active-project';
      const keys=[listKey,selectionKey,itemsKey,requestsKey];
      if(keys.some(key=>pending.has(key))) throw Error('A project save is already in progress.');
      keys.forEach(key=>pending.add(key));
      try {
        const list=requireResult(await client.rpc('ariba_delete_project',{
          target_id:projectId,expected_revision:values.get(listKey)?.revision??null
        }).single());
        values.set(listKey,list);
        values.delete(itemsKey);
        values.delete(requestsKey);
        if(values.get(selectionKey)?.payload===projectId) values.delete(selectionKey);
        return list.payload;
      } finally { keys.forEach(key=>pending.delete(key)); }
    },
    async removeItem(key) {
      return write(key,async previous => {
        if (!previous) return;
        const deleted = requireResult(await table().delete().eq('owner_id',userId)
          .eq('storage_key',key).eq('revision',previous.revision).select('storage_key').maybeSingle());
        if (!deleted) throw conflict();
        values.delete(key);
      });
    },
    revision(key){return values.get(key)?.revision||0},
    isAccount: true
  };
}

export function accountEvidence(client,userId) {
  const bucket = client.storage.from('ariba-account-evidence');
  const metadata = () => client.from('ariba_evidence');
  const path = id => userId + '/' + id;
  const queue = () => client.from('ariba_evidence_cleanup');
  let cleanup;
  async function removeFiles(ids) {
    requireResult(await bucket.remove(ids.map(path)));
    requireResult(await metadata().delete().eq('owner_id',userId).in('id',ids));
    requireResult(await queue().delete().eq('owner_id',userId).in('evidence_id',ids));
  }
  async function drain() {
    for (;;) {
      const pending=requireResult(await queue().select('evidence_id').eq('owner_id',userId).limit(100));
      if(!pending.length) return;
      await removeFiles(pending.map(row=>row.evidence_id));
    }
  }
  return {
    flushCleanup() {
      if(cleanup) return cleanup.then(()=>this.flushCleanup());
      cleanup=drain().finally(()=>{ cleanup=undefined; });
      return cleanup;
    },
    async original(id){return requireResult(await bucket.download(path(id)))},
    async list(scope, projectId,metadataOnly=false) {
      let query = metadata().select('id,scope,name,added').eq('owner_id',userId).order('added').order('id');
      if (scope) query = query.eq('scope',scope);
      else if(projectId) query = query.like('scope','["'+projectId+'",%');
      const rows = [];
      for (let offset=0;;offset+=200) {
        const page = requireResult(await query.range(offset,offset+199));
        rows.push(...page);
        if (page.length<200) break;
      }
      if(metadataOnly)return rows;
      const images=[];
      for (let offset=0;offset<rows.length;offset+=6) {
        images.push(...await Promise.all(rows.slice(offset,offset+6).map(async row=>({
          ...row,file:requireResult(await bucket.download(path(row.id)))
        }))));
      }
      return images;
    },
    async add(images) {
      const inserted = [];
      try {
        for (const {file,...image} of images) {
          requireResult(await bucket.upload(path(image.id),file,{contentType:file.type}));
          inserted.push(image);
        }
        if (inserted.length) requireResult(await metadata().insert(inserted.map(image=>({...image,owner_id:userId}))));
      } catch (error) {
        if (inserted.length) await bucket.remove(inserted.map(image=>path(image.id)));
        throw error;
      }
    },
    async remove(ids) {
      if (!ids.length) return;
      requireResult(await queue().upsert(ids.map(evidence_id=>({owner_id:userId,evidence_id})),{
        onConflict:'owner_id,evidence_id',ignoreDuplicates:true
      }));
      await this.flushCleanup();
    }
  };
}
