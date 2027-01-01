import os, unittest
from unittest.mock import patch, MagicMock
import catalog, server

class PruebasCatalogo(unittest.TestCase):
    def setUp(self):
        env=patch.dict(os.environ,{'CATALOG_SUPABASE_URL':'https://example.invalid','CATALOG_SERVICE_ROLE_KEY':'sb_secret_prueba'})
        env.start()
        self.addCleanup(env.stop)

    def peticion(self,path,data=None):
        response=MagicMock()
        response.__enter__.return_value.read.return_value=b'[]'
        with patch('catalog.urllib.request.urlopen',return_value=response) as call:
            catalog.rest(path,data)
        return call.call_args.args[0]

    def test_secreta(self):
        req=self.peticion('ct_catalog_products')
        self.assertEqual(req.get_header('Apikey'),'sb_secret_prueba')
        self.assertFalse(req.has_header('Authorization'))

    def test_heredada(self):
        with patch.dict(os.environ,{'CATALOG_SERVICE_ROLE_KEY':'eyJprueba'}):
            self.assertEqual(self.peticion('ejemplo').get_header('Authorization'),'Bearer eyJprueba')

    def test_rpc(self):
        self.assertFalse(self.peticion('rpc/ct_catalog_search',{'terms':['leche']}).has_header('Prefer'))

    def test_duplicados(self):
        self.assertIn('ignore-duplicates',self.peticion('ct_catalog_products',[]).get_header('Prefer'))

    def test_limite_foto(self):
        with patch.object(catalog,'verify_user',return_value=True):
            r=server.app.test_client().post('/api/products/ai-draft',headers={'Authorization':'Bearer demo'},json={'image':'A'*1500001})
            self.assertEqual(r.status_code,413)

    def test_etiqueta_sin_sesion(self):
        r=server.app.test_client().post('/api/products/ai-draft',json={})
        self.assertEqual(r.status_code,401)
