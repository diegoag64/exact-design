// Feed simulated selections into an isolated editor session.
export function inspectionFixture(request:typeof fetch) {
  return async (body:object) => {
    const response=await request('method' in body ? '/inspect' : '/events',{body:JSON.stringify(body)});
    const data=await response.json();
    if(!response.ok || data.error)throw Error(data.error?.message);
    return data.ok??data;
  };
}
