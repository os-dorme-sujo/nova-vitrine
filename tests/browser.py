"""Somente localhost. O navegador recebe respostas sintéticas, sem contato com o projeto hospedado."""
import base64
import json
import os
import time
import uuid
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect

base = 'http://127.0.0.1:' + os.getenv('PORT', '4275') + '/'
uid, sid, pid = [str(uuid.uuid4()) for _ in range(3)]
shop = dict(id=sid, name='Loja teste', style='Ambos', active=True, version=1, rank_score=0)
other = {**shop, 'id': str(uuid.uuid4()), 'name': 'Outra loja'}
product = dict(id=pid, store_id=sid, name='Camisa', category='Moda', description='Camisa de teste',
               available=True, images=[], thumb='', price=1000, promo_price=0, active=True, version=1)
profile = dict(id=uid, name='Cliente teste', phone='11999999999', address='Rua teste 20', birth_date='2000-01-01')
user = dict(id=uid, email='test@example.org', email_confirmed_at='2026-01-01T00:00:00Z',
            app_metadata=dict(providers=['email']), user_metadata={})


def encoded(data):
    return base64.urlsafe_b64encode(json.dumps(data).encode()).decode().rstrip('=')


def test_layout(browser, width):
    context = browser.new_context(viewport=dict(width=width, height=850), service_workers='block')
    page = context.new_page()
    page.set_default_timeout(6000)
    errors = []
    calls = []
    mode = {'role': 'customer', 'providers': {}}
    page.on('pageerror', lambda error: errors.append(str(error)))

    def respond(route):
        req = route.request
        url = urlparse(req.url)
        if url.hostname == '127.0.0.1':
            return route.continue_()
        if url.hostname != 'abcdefghijklmnopqrst.supabase.co':
            errors.append('Origem inesperada')
            return route.abort()
        endpoint = url.path.split('/')[-1]
        fields = req.post_data_json if req.post_data else {}
        role = mode['role']
        query = parse_qs(url.query)
        store_filter = query.get('store_id', query.get('id', ['']))[0]
        target = other if store_filter == 'eq.' + other['id'] else shop
        data = []
        if endpoint == 'settings':
            if mode['providers'] is None:
                return route.fulfill(status=503, json={})
            data = dict(external=mode['providers'])
        elif endpoint == 'authorize':
            return route.fulfill(status=200, content_type='text/plain', body='OAuth de teste')
        elif endpoint == 'token':
            token = '.'.join([encoded({'alg':'HS256'}), encoded({'sub':uid,'exp':int(time.time())+3600}), 'c2ln'])
            data = dict(user=user, token_type='bearer', access_token=token, refresh_token=str(uuid.uuid4()), expires_in=3600)
        elif endpoint == 'user':
            data = user
        elif endpoint == 'profiles':
            data = [] if role == 'new' else [profile]
        elif endpoint == 'store_members' and role == 'owner':
            links = [dict(store_id=sid, role='owner'),dict(store_id=other['id'], role='operator')]
            data = [x for x in links if not store_filter or x['store_id'] == target['id']]
        elif endpoint == 'app_flags':
            data = [dict(maintenance=False, coupons=True, combos=True)]
        elif endpoint == 'stores':
            data = [shop,other] if store_filter.startswith('in.') else [target]
        elif endpoint == 'products':
            data = [product]
        elif endpoint == 'store_payments':
            data = [dict(pix_key='')] if target == shop else []
        elif endpoint == 'nv_can_review':
            data = False
        elif endpoint == 'nv_command':
            action = fields['p_action']
            calls.append(action)
            if action == 'session':
                data = dict(id=uid)
            elif action == 'inventory':
                data = [{**product, 'stock': 10}]
            elif action == 'checkout':
                payload = fields['p_data']
                assert set(payload['items'][0]) == {'id', 'kind', 'qty'}
                assert payload['expectedTotal'] == 1000
                data = dict(id=str(uuid.uuid4()), total=1000, storeName=shop['name'])
            elif action == 'register':
                assert 'role' not in fields['p_data']
                mode['role'] = 'customer'
                data = {}
            elif action == 'dev_summary':
                if role != 'dev':
                    return route.fulfill(status=403, json={'message': 'denied'})
                data = dict(stores=1, orders=0, redeemed=0, notes='')
            else:
                data = {}
        elif endpoint not in ['logout','store_members','wishlist','nv_orders','nv_questions','nv_reviews','combos','coupons']:
            errors.append('endpoint ' + endpoint)
        if 'vnd.pgrst.object' in req.headers.get('accept', '') and isinstance(data,list):
            data = data[0] if data else None
        route.fulfill(status=200, content_type='application/json', body=json.dumps(data))

    context.route('**/*', respond)

    def visit(path, selector):
        page.goto(base + '#' + path)
        page.wait_for_load_state('networkidle')
        page.locator(selector).first.wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth + 1'), path
        assert not errors, errors

    def enter():
        page.locator('#continue-email').click()
        page.locator('#login [name=email]').fill(user['email'])
        page.locator('#login [name=password]').fill(str(uuid.uuid4()))
        page.locator('#login button[type=submit]').click()

    def leave():
        visit('/conta', '.conta-logout')
        page.locator('.conta-logout').click()
        page.locator('#continue-email').wait_for()
        assert page.evaluate('Object.keys(sessionStorage).every(k => !/^nv:(cart|cep|recent|checkout):/.test(k))')

    try:
        visit('admin', '#continue-email')
        assert not page.locator('#site-footer').is_visible()
        for providers in [None, {}, {'google': True}]:
            mode['providers'] = providers
            visit('/cadastro', '#access')
            visit('/login', '#continue-email')
            expect(page.locator('#google')).to_be_visible(visible=bool((providers or {}).get('google')))
            assert page.locator('.login-actions button').count() == 2
        page.locator('#google').click()
        page.wait_for_url('https://abcdefghijklmnopqrst.supabase.co/auth/v1/authorize?*')
        query = parse_qs(urlparse(page.url).query)
        assert query['provider'] == ['google']
        assert query['redirect_to'] == [base + '?flow=oauth']
        assert query['code_challenge_method'][0].lower() == 's256' and query['code_challenge'][0]
        visit('/login', '#continue-email')
        enter()
        page.locator('a.store').first.wait_for()
        visit('/dev-painel', 'h1')
        expect(page.locator('h1')).to_have_text('Acesso indisponível')
        visit('/loja/' + sid, '[data-add]')
        visit('/produto/' + sid + '/' + pid, '#add')
        page.locator('#add').click()
        visit('/carrinho', '.cart-line')
        visit('/checkout/' + sid, '#order')
        page.locator('#order [type=submit]').click()
        page.locator('.success').wait_for()
        assert 'checkout' in calls
        visit('/pedidos', '#orders')
        leave()
        mode['role'] = 'owner'
        enter()
        page.locator('#panel').wait_for()
        for tab, selector in [('produtos','[data-edit]'),('combos','#table'),('cupons','#table'),
                              ('pedidos','#orders'),('perguntas','#qs'),('perfil','#perfil')]:
            visit('admin/' + tab, selector)
            if tab == 'produtos':
                page.locator('[data-edit]').first.click()
                page.locator('#pf').wait_for()
                page.keyboard.press('Escape')
        visit('/conta', '[data-shop]')
        page.locator('[data-shop]').select_option(other['id'])
        expect(page.locator('#c-banner .copy p')).to_contain_text(other['name'])
        visit('admin/perfil', '.admin-store')
        expect(page.locator('.admin-store')).to_have_text(other['name'])
        assert page.locator('.admin-nav a[href="#admin/perfil"]').count() == 0
        leave()
        mode['role'] = 'dev'
        enter()
        page.locator('a.store').first.wait_for()
        visit('/dev-painel', '#notes')
        leave()
        mode['role'] = 'new'
        enter()
        page.locator('#signup').wait_for()
        for name, value in [('name',profile['name']),('phone',profile['phone']),('address',profile['address']),
                            ('birthDate',profile['birth_date'])]:
            page.locator('#signup [name=' + name + ']').fill(value)
        page.locator('[name=terms]').check()
        page.locator('#signup [type=submit]').click()
        page.locator('a.store').first.wait_for()
        assert 'register' in calls
        assert not errors, errors
        print('OK', width, 'px')
    except Exception:
        print('Falha', width, page.url, page.locator('#main').inner_text()[:200], errors)
        raise
    finally:
        context.close()


with sync_playwright() as playwright:
    browser = playwright.chromium.launch(channel=os.getenv('BROWSER_CHANNEL', 'msedge'), headless=True)
    try:
        # O worker real só é testado na tela de entrada, sem sessão.
        ctx = browser.new_context()
        ctx.route('https://abcdefghijklmnopqrst.supabase.co/**', lambda route: route.abort())
        page = ctx.new_page()
        page.goto(base + '#/login')
        page.wait_for_load_state('networkidle')
        page.evaluate('navigator.serviceWorker.ready')
        page.reload()
        page.wait_for_load_state('networkidle')
        page.locator('#continue-email').wait_for(timeout=6000)
        cached = page.evaluate('async () => (await caches.keys()).length && (await (await caches.open((await caches.keys())[0])).keys()).map(r => r.url)')
        assert cached and all(url.startswith(base) and '?' not in url for url in cached)
        assert all(not url.endswith(('.sql','.env','.map')) for url in cached)
        assert page.request.get(base + 'private-data/import.sql').status == 404
        ctx.set_offline(True)
        page.reload()
        page.locator('#continue-email').wait_for(timeout=6000)
        print('OK PWA offline')
        ctx.close()
        for width in [390, 1366]:
            test_layout(browser, width)
    finally:
        browser.close()
