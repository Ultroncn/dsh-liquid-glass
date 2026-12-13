<div align="center">

<h1>Liquid Glass</h1>
<p><strong>Superfícies translúcidas e fundos personalizados para DeepSeek Harness.</strong></p>
<p><code>dsh-liquid-glass</code></p>

<p><a href="README.md">简体中文</a> · <a href="README.en.md">English</a> · <a href="README.ja.md">日本語</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.de.md">Deutsch</a> · <a href="README.ru.md">Русский</a> · <strong>Português (Brasil)</strong></p>
<p><a href="CHANGELOG.md">Histórico de alterações</a> · <a href="LICENSE">Licença MIT</a></p>

<p>
  <a href="https://www.npmjs.com/package/dsh-liquid-glass"><img alt="Versão no npm" src="https://img.shields.io/npm/v/dsh-liquid-glass?style=flat-square"></a>
  <a href="https://www.npmjs.com/package/dsh-liquid-glass"><img alt="Total de downloads no npm" src="https://img.shields.io/npm/dt/dsh-liquid-glass?style=flat-square&amp;label=total%20downloads"></a>
  <a href="https://github.com/Ultroncn/dsh-liquid-glass/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/Ultroncn/dsh-liquid-glass/ci.yml?branch=main&amp;style=flat-square&amp;label=CI"></a>
  <a href="#compatibilidade-e-dados"><img alt="DSH Desktop + Web" src="https://img.shields.io/badge/DSH-Desktop%20%2B%20Web-2563eb?style=flat-square"></a>
  <a href="LICENSE"><img alt="Licença MIT" src="https://img.shields.io/badge/License-MIT-2ea44f?style=flat-square"></a>
  <a href="https://dsh-insights.com/p/Ultroncn/dsh-liquid-glass/"><img alt="DSH Insights" src="https://dsh-insights.com/badge/Ultroncn/dsh-liquid-glass.svg"></a>
</p>

<p><a href="https://awesome-dsh-plugin.com/p/Ultroncn/dsh-liquid-glass/">Catálogo de plugins</a> · <a href="https://www.npmjs.com/package/dsh-liquid-glass">npm</a> · <a href="https://github.com/Ultroncn/dsh-liquid-glass/releases">Versões</a> · <a href="https://github.com/Ultroncn/dsh-liquid-glass/issues">Relatar problemas</a></p>

</div>

O Liquid Glass adiciona superfícies translúcidas e fundos com imagens ou vídeos ao [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). É um plugin mantido pela comunidade.

> **Versão 0.7.2.** No macOS, a barra lateral mantém o fundo original em tela cheia. Os planos de fundo e os temas funcionam com o isolamento do cliente ativado. Consulte o [histórico de alterações](CHANGELOG.md).

## Instalação e acesso

Procure por `dsh-liquid-glass` no catálogo de plugins do DSH e confira se o autor é **Ultroncn**. No campo de adição de plugins do aplicativo, digite `dsh-liquid-glass@0.7.2`.

No aplicativo para desktop, instale e atualize o plugin pelo próprio aplicativo. As versões para desktop e web usam perfis separados.

Ao usar o terminal, substitua `web` pelo perfil em que você executa o DSH.

```sh
dsh plugin --profile web add dsh-liquid-glass@0.7.2 --registry=https://registry.npmjs.org/
```

Reinicie o DSH após instalar ou atualizar. Abra **Settings → General → Theme background** (**设置 → 通用 → 主题背景**), logo abaixo de **Appearance**. O interruptor principal controla o efeito de vidro e o fundo em conjunto. Suas preferências ficam salvas ao desativá-lo.

Para atualizar para 0.7.2, execute o mesmo comando. Ele especifica a versão e usa o registro oficial do npm. Se aparecer `ERR_PNPM_ADDING_TO_ROOT`, adicione `-w` depois de `add`.

## Como usar

1. Escolha **Regular**, **Clear** ou **Frost** e ajuste a transparência da interface entre 3% e 95%.
2. Em **Background**, escolha uma imagem local, um link de imagem ou um vídeo local MP4/WebM de até 100 MiB. O navegador precisa oferecer suporte ao codec. No seletor de fundo principal, confira a prévia e clique em **Save**. Os vídeos se repetem sem som e podem ser pausados.
3. Em **Background**, use **Add images or video** para selecionar várias fotos. Clique em uma miniatura para aplicar o fundo ou use o botão de substituição. Em **Rotation settings**, ajuste a ordem e o momento da troca. O DSH avalia a rotação ao ser aberto.
4. Abra **Advanced settings** para configurar separadamente os modos claro e escuro e ajustar a proteção de leitura, a tonalidade, o desfoque dos menus, o enquadramento, a posição, o brilho e o escurecimento. Você também pode exibir um quadro estático do vídeo.

## Captura de tela

Interface da versão 0.4.0 no DSH 0.2.2-rc.2 Web.

![Configurações de efeitos e fundo no DSH Web](https://raw.githubusercontent.com/Ultroncn/dsh-liquid-glass/v0.4.0/assets/screenshots/v0.4.0/02-settings-background.jpg)

## Compatibilidade e dados

O plugin é compatível com as versões do DSH para desktop e web. A interface está disponível em inglês e chinês simplificado. Consulte os [resultados de validação](docs/v0.4.0-validation.md) e o [histórico de alterações](CHANGELOG.md).

As preferências e imagens ficam no `localStorage` do site. Os vídeos ficam no IndexedDB. O plugin funciona sem servidor próprio nem telemetria. Para desinstalar, execute `dsh plugin --profile web remove dsh-liquid-glass` com o mesmo perfil. Para liberar o armazenamento, remova os fundos salvos nas configurações antes de desinstalar.
