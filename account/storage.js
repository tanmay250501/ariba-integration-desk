function requireResult({data,error}) {
  if (error) throw error;
  return data;
}

export async function accountStorage(client, userId) {
  const table = () => client.from('ariba_account_data');
  const rows = requireResult(await table().select('storage_key,payload,revision'));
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
        if (previous) {
          result = await table().update({payload,revision:previous.revision + 1})
            .eq('owner_id',userId).eq('storage_key',key).eq('revision',previous.revision)
            .select('storage_key,payload,revision').maybeSingle();
        } else {
          result = await table().insert({owner_id:userId,storage_key:key,payload})
            .select('storage_key,payload,revision').single();
        }
        if (result.error?.code === '23505') throw conflict();
        const row = requireResult(result);
        if (!row) throw conflict();
        values.set(key,row);
      });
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
    isAccount: true
  };
}

export function accountEvidence(client,userId) {
  const bucket = client.storage.from('ariba-account-evidence');
  const metadata = () => client.from('ariba_evidence');
  const path = id => userId + '/' + id;
  return {
    async list(scope, projectId) {
      let query = metadata().select('id,scope,name,added').eq('owner_id',userId).order('added').order('id');
      if (scope) query = query.eq('scope',scope);
      else if(projectId) query = query.like('scope','["'+projectId+'",%');
      const rows = [];
      for (let offset=0;;offset+=200) {
        const page = requireResult(await query.range(offset,offset+199));
        rows.push(...page);
        if (page.length<200) break;
      }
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
      requireResult(await metadata().delete().eq('owner_id',userId).in('id',ids));
      requireResult(await bucket.remove(ids.map(path)));
    }
  };
}
