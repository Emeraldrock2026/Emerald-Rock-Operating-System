"""Names for the opaque addresses of server actions, read from the local dev server's own copy of a module."""
import re,urllib.request
def server_ids(module):
 text=urllib.request.urlopen(f'http://localhost:8080/{module}').read().decode()
 return {i:n for n,i in re.findall(r'export const (\w+) = createServerFn[^\n]*?createClientRpc\("([0-9a-f]+)"\)',text)}
