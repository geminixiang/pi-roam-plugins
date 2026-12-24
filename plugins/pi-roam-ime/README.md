# IME Enter

In [Pi Roam](https://pi.dev/roam)'s Mac app and in Safari, the Enter that picks a word in Zhuyin, Pinyin or another input method could send a half-written message. This plugin keeps that Enter to the input method. The next Enter sends as usual.

WebKit ends the composition before it reports the key, so the page can't tell it from an Enter meant to send, except by its key code, 229: "the input method took this one".
