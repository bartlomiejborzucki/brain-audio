<script lang="ts">
  import Logo from '../components/Logo.svelte';
  import WaveArt from '../components/WaveArt.svelte';
  import { session } from '../lib/session.svelte';

  let username = $state('');
  let password = $state('');
  let error = $state<string | null>(null);
  let busy = $state(false);

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = null;
    try {
      await session.login(username.trim(), password);
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="login">
  <div class="art"><WaveArt seed={3} gradient="aurora" lines={46} /></div>
  <form onsubmit={submit}>
    <div class="brand"><Logo size={56} /><h1>Brain Audio</h1></div>
    <p class="muted">Twoja muzyka bez strat jakości.</p>
    <label>
      <span>Użytkownik</span>
      <input autocomplete="username" bind:value={username} required autocapitalize="off" spellcheck="false" />
    </label>
    <label>
      <span>Hasło</span>
      <input type="password" autocomplete="current-password" bind:value={password} required />
    </label>
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button type="submit" class="btn primary" disabled={busy}>{busy ? 'Logowanie…' : 'Zaloguj'}</button>
  </form>
</div>

<style>
  .login {
    min-height: 100dvh;
    display: grid;
    place-items: center;
    padding: 24px;
    position: relative;
    overflow: hidden;
  }
  .art {
    position: absolute;
    inset: 0;
    opacity: 0.55;
  }
  form {
    position: relative;
    width: min(400px, 100%);
    background: color-mix(in srgb, var(--panel) 82%, transparent);
    backdrop-filter: blur(18px);
    border: 1px solid var(--line);
    border-radius: 24px;
    padding: 32px 28px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  h1 {
    margin: 0;
    font-size: 1.8rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  label span {
    font-size: 0.85rem;
    color: var(--muted);
  }
  .error {
    color: #ff8a9a;
    margin: 0;
  }
  .primary {
    margin-top: 6px;
    justify-content: center;
    padding: 14px;
  }
</style>
