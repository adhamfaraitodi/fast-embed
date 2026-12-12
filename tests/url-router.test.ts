import { describe, expect, test } from "bun:test";
import { detectLinks } from "../src/utils/url-router";

describe("detectLinks", () => {
  test("detects standard X and Twitter status links and strips tracking query params", () => {
    const content =
      "cek ini https://x.com/elonmusk/status/1899999999999999999?s=20&t=abc123 dan https://mobile.twitter.com/jack/status/20?s=46";
    const links = detectLinks(content);

    expect(links).toHaveLength(2);
    expect(links[0]).toEqual({
      platform: "x",
      rawUrl: "https://x.com/elonmusk/status/1899999999999999999?s=20&t=abc123",
      cleanUrl: "https://x.com/elonmusk/status/1899999999999999999",
      spoiler: false,
      username: "elonmusk",
      postId: "1899999999999999999",
      kind: "post",
      isShortLink: false,
    });
    expect(links[1]).toEqual({
      platform: "x",
      rawUrl: "https://mobile.twitter.com/jack/status/20?s=46",
      cleanUrl: "https://x.com/jack/status/20",
      spoiler: false,
      username: "jack",
      postId: "20",
      kind: "post",
      isShortLink: false,
    });
  });

  test("detects i/web/status X links", () => {
    const links = detectLinks("https://x.com/i/web/status/1234567890123456789?ref=share");
    expect(links).toHaveLength(1);
    expect(links[0]?.platform).toBe("x");
    expect(links[0]?.username).toBe("i");
    expect(links[0]?.postId).toBe("1234567890123456789");
    expect(links[0]?.cleanUrl).toBe("https://x.com/i/status/1234567890123456789");
  });

  test("detects full TikTok video and photo URLs and strips tracking params", () => {
    const content = [
      "https://www.tiktok.com/@catlover.id/video/7345678901234567890?is_from_webapp=1&sender_device=pc",
      "https://www.tiktok.com/@photoguy/photo/7399999999999999999?_r=1",
    ].join(" ");

    const links = detectLinks(content);
    expect(links).toHaveLength(2);
    expect(links[0]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://www.tiktok.com/@catlover.id/video/7345678901234567890",
      username: "catlover.id",
      postId: "7345678901234567890",
      kind: "video",
      isShortLink: false,
    });
    expect(links[1]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://www.tiktok.com/@photoguy/photo/7399999999999999999",
      username: "photoguy",
      postId: "7399999999999999999",
      kind: "photo",
      isShortLink: false,
    });
  });

  test("detects TikTok short links (vt, vm, /t/, m.tiktok.com/v/)", () => {
    const content = [
      "https://vt.tiktok.com/ZSjAbCdEf/",
      "https://vm.tiktok.com/ZM6XyZ123/?_t=123",
      "https://www.tiktok.com/t/ZT8AbCdEf/",
      "https://m.tiktok.com/v/7345678901234567890.html?share=1",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(4);
    expect(links[0]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://vt.tiktok.com/ZSjAbCdEf/",
      isShortLink: true,
    });
    expect(links[1]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://vm.tiktok.com/ZM6XyZ123/",
      isShortLink: true,
    });
    expect(links[2]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://www.tiktok.com/t/ZT8AbCdEf/",
      isShortLink: true,
    });
    expect(links[3]).toMatchObject({
      platform: "tiktok",
      cleanUrl: "https://m.tiktok.com/v/7345678901234567890.html",
      postId: "7345678901234567890",
      isShortLink: true,
    });
  });

  test("detects YouTube Community Post links and normalizes to /post/<id>", () => {
    const content = [
      "https://www.youtube.com/post/UgkxAbCdEf1234567890?si=tracking123",
      "https://www.youtube.com/channel/UC123456/community?lb=UgkxSecondPost999&si=abc",
      "https://m.youtube.com/@mkbhd/community?lb=UgkxThirdPost777",
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    ].join(" ");

    const links = detectLinks(content);
    expect(links).toHaveLength(3);
    expect(links[0]).toMatchObject({
      platform: "youtube",
      postId: "UgkxAbCdEf1234567890",
      cleanUrl: "https://www.youtube.com/post/UgkxAbCdEf1234567890",
      kind: "community",
    });
    expect(links[1]).toMatchObject({
      platform: "youtube",
      postId: "UgkxSecondPost999",
      cleanUrl: "https://www.youtube.com/post/UgkxSecondPost999",
      kind: "community",
    });
    expect(links[2]).toMatchObject({
      platform: "youtube",
      postId: "UgkxThirdPost777",
      cleanUrl: "https://www.youtube.com/post/UgkxThirdPost777",
      kind: "community",
    });
  });

  test("detects Instagram /p/ posts (including utm_source & lqvp copy links), reels, and share links", () => {
    const content = [
      "https://www.instagram.com/p/DgsJkWXHUew/?utm_source=ig_web_copy_link&lqvp=NTc4MTIwNjQ2YQ==",
      "https://www.instagram.com/reels/D1xyz987/?utm_source=ig_web",
      "https://www.instagram.com/natgeo/reel/E2uvw456/",
      "https://www.instagram.com/share/reel/BAcDef123",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(4);
    expect(links[0]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/p/DgsJkWXHUew/",
      postId: "DgsJkWXHUew",
      kind: "post",
      isShortLink: false,
    });
    expect(links[1]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/reel/D1xyz987/",
      postId: "D1xyz987",
      kind: "reel",
      isShortLink: false,
    });
    expect(links[2]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/reel/E2uvw456/",
      postId: "E2uvw456",
      kind: "reel",
      isShortLink: false,
    });
    expect(links[3]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/share/reel/BAcDef123",
      kind: "share",
      isShortLink: true,
    });
  });

  test("detects extended Instagram variants (tv, clips, reels/videos, share/v|tv, instagr.am, web/mobile subdomains, embed & shim links)", () => {
    const content = [
      "https://www.instagram.com/tv/C9tvVideo01/?igsh=xyz",
      "https://www.instagram.com/creator.id/tv/C9tvVideo02/",
      "https://m.instagram.com/clips/C8clipReel1/?utm_source=ig_web",
      "https://web.instagram.com/someuser/clips/C8clipReel2/",
      "https://www.instagram.com/reels/videos/C7reelVid99/",
      "https://www.instagram.com/share/v/BShareVid01/",
      "https://www.instagram.com/share/tv/BShareTv02",
      "https://www.instagram.com/share/BPlainShare03/",
      "https://instagr.am/p/DShortDom04/?img_index=2",
      "https://mobile.instagram.com/p/DEmbedPost05/embed/captioned/",
      "https://l.instagram.com/?u=https%3A%2F%2Fwww.instagram.com%2Freel%2FDShimReel06%2F%3Figsh%3Dabc&e=AT123",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(11);
    expect(links[0]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/tv/C9tvVideo01/",
      postId: "C9tvVideo01",
      kind: "video",
      isShortLink: false,
    });
    expect(links[1]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/tv/C9tvVideo02/",
      username: "creator.id",
      postId: "C9tvVideo02",
      kind: "video",
    });
    expect(links[2]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/reel/C8clipReel1/",
      postId: "C8clipReel1",
      kind: "reel",
    });
    expect(links[3]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/reel/C8clipReel2/",
      username: "someuser",
      postId: "C8clipReel2",
      kind: "reel",
    });
    expect(links[4]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/reel/C7reelVid99/",
      postId: "C7reelVid99",
      kind: "reel",
    });
    expect(links[5]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/share/v/BShareVid01",
      postId: "BShareVid01",
      kind: "share",
      isShortLink: true,
    });
    expect(links[6]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/share/tv/BShareTv02",
      postId: "BShareTv02",
      kind: "share",
      isShortLink: true,
    });
    expect(links[7]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/share/BPlainShare03",
      postId: "BPlainShare03",
      kind: "share",
      isShortLink: true,
    });
    expect(links[8]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/p/DShortDom04/",
      postId: "DShortDom04",
      kind: "post",
    });
    expect(links[9]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/p/DEmbedPost05/",
      postId: "DEmbedPost05",
      kind: "post",
    });
    expect(links[10]).toMatchObject({
      platform: "instagram",
      cleanUrl: "https://www.instagram.com/reel/DShimReel06/",
      postId: "DShimReel06",
      kind: "reel",
    });
  });

  test("detects Facebook reels, watch, posts, and /share/ + fb.watch short links", () => {
    const content = [
      "https://fb.watch/abcDEF123/?mibextid=123",
      "https://www.facebook.com/share/r/1A2B3C4D/?mibextid=wwXIfr",
      "https://www.facebook.com/share/v/9X8Y7Z/",
      "https://www.facebook.com/share/p/5P6Q7R/",
      "https://www.facebook.com/reel/123456789012345/?s=yWDuG2",
      "https://www.facebook.com/watch/?v=998877665544&ref=sharing",
      "https://m.facebook.com/somepage/posts/pfbid02abc123?mibextid=xyz",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(7);
    expect(links[0]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://fb.watch/abcDEF123/",
      kind: "share",
      isShortLink: true,
    });
    expect(links[1]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/share/r/1A2B3C4D/",
      kind: "share",
      isShortLink: true,
    });
    expect(links[2]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/share/v/9X8Y7Z/",
      kind: "share",
      isShortLink: true,
    });
    expect(links[3]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/share/p/5P6Q7R/",
      kind: "share",
      isShortLink: true,
    });
    expect(links[4]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/reel/123456789012345/",
      postId: "123456789012345",
      kind: "reel",
      isShortLink: false,
    });
    expect(links[5]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=998877665544",
      postId: "998877665544",
      kind: "video",
      isShortLink: false,
    });
    expect(links[6]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/somepage/posts/pfbid02abc123",
      kind: "post",
      isShortLink: false,
    });
  });

  test("detects extended Facebook post variants (groups, story.php, permalink.php, slugged posts, photo.php, page photos, events, free/mtouch/fb.com)", () => {
    const content = [
      "https://www.facebook.com/groups/indonesiagaming/posts/987654321012345/?mibextid=abc",
      "https://m.facebook.com/groups/1122334455/permalink/pfbid02GroupPostXYZ/",
      "https://www.facebook.com/groups/1122334455/?multi_permalinks=7766554433&ref=share",
      "https://m.facebook.com/story.php?story_fbid=pfbid02StoryAbc123&id=100064889900&mibextid=Nif5oz",
      "https://www.facebook.com/permalink.php?story_fbid=5544332211&id=1000112233",
      "https://www.facebook.com/IGN/posts/gta-6-trailer-2-breakdown/pfbid02SluggedPost99/",
      "https://fb.com/somecreator/permalink/8899001122/",
      "https://www.facebook.com/photo.php?fbid=pfbid02PhotoPhp77&set=a.12345&type=3",
      "https://www.facebook.com/natgeo/photos/a.1015012345/1015987654321/?type=3",
      "https://www.facebook.com/share/post/1SharePostWord/",
      "https://free.facebook.com/share/1PlainShareCode/?mibextid=wwXIfr",
      "https://mtouch.facebook.com/events/90909090/permalink/80808080/",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(12);
    expect(links[0]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/groups/indonesiagaming/posts/987654321012345/",
      postId: "987654321012345",
      kind: "post",
      isShortLink: false,
    });
    expect(links[1]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/groups/1122334455/permalink/pfbid02GroupPostXYZ/",
      postId: "pfbid02GroupPostXYZ",
      kind: "post",
      isShortLink: false,
    });
    expect(links[2]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/groups/1122334455/posts/7766554433/",
      postId: "7766554433",
      kind: "post",
      isShortLink: false,
    });
    expect(links[3]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/permalink.php?story_fbid=pfbid02StoryAbc123&id=100064889900",
      postId: "pfbid02StoryAbc123",
      kind: "post",
      isShortLink: false,
    });
    expect(links[4]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/permalink.php?story_fbid=5544332211&id=1000112233",
      postId: "5544332211",
      kind: "post",
      isShortLink: false,
    });
    expect(links[5]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/IGN/posts/pfbid02SluggedPost99",
      username: "IGN",
      postId: "pfbid02SluggedPost99",
      kind: "post",
    });
    expect(links[6]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/somecreator/posts/8899001122",
      username: "somecreator",
      postId: "8899001122",
      kind: "post",
    });
    expect(links[7]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/photo/?fbid=pfbid02PhotoPhp77",
      postId: "pfbid02PhotoPhp77",
      kind: "photo",
    });
    expect(links[8]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/natgeo/photos/a.1015012345/1015987654321/",
      username: "natgeo",
      postId: "1015987654321",
      kind: "photo",
    });
    expect(links[9]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/share/post/1SharePostWord/",
      postId: "1SharePostWord",
      kind: "share",
      isShortLink: true,
    });
    expect(links[10]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/share/1PlainShareCode/",
      postId: "1PlainShareCode",
      kind: "share",
      isShortLink: true,
    });
    expect(links[11]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/events/90909090/permalink/80808080/",
      postId: "80808080",
      kind: "post",
      isShortLink: false,
    });
  });

  test("detects extended Facebook video & reel variants (watch/live, video.php, reels plural, page reels, group videos, fb.watch/v/, fb.gg, plugins/video.php)", () => {
    const content = [
      "https://www.facebook.com/watch/live/?v=111222333444&ref=watch_permalink",
      "https://www.facebook.com/somepage/watch/?v=222333444555",
      "https://www.facebook.com/video.php?v=333444555666",
      "https://m.facebook.com/video/video.php?id=444555666777",
      "https://www.facebook.com/videos/555666777888/",
      "https://www.facebook.com/IGN/videos/vb.12345/cool-gameplay/666777888999/?type=2&theater",
      "https://www.facebook.com/groups/123456789/videos/777888999000/",
      "https://www.facebook.com/reels/888999000111/?s=single_unit",
      "https://web.facebook.com/creatorpage/reel/999000111222/",
      "https://fb.watch/v/AbCdEf987/",
      "https://fb.gg/v/123123123123/",
      "https://fb.gg/v/ShortGgCode/",
      "https://www.facebook.com/share/video/VidShareCode1/",
      "https://www.facebook.com/plugins/video.php?href=https%3A%2F%2Fwww.facebook.com%2Fwatch%2F%3Fv%3D1010101010&show_text=0",
      "https://l.facebook.com/l.php?u=https%3A%2F%2Fwww.facebook.com%2Freel%2F2020202020%2F&h=AT123",
    ].join("\n");

    const links = detectLinks(content);
    expect(links).toHaveLength(15);
    expect(links[0]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=111222333444",
      postId: "111222333444",
      kind: "video",
    });
    expect(links[1]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=222333444555",
      postId: "222333444555",
      kind: "video",
    });
    expect(links[2]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=333444555666",
      postId: "333444555666",
      kind: "video",
    });
    expect(links[3]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=444555666777",
      postId: "444555666777",
      kind: "video",
    });
    expect(links[4]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=555666777888",
      postId: "555666777888",
      kind: "video",
    });
    expect(links[5]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/IGN/videos/666777888999/",
      username: "IGN",
      postId: "666777888999",
      kind: "video",
    });
    expect(links[6]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/groups/123456789/videos/777888999000/",
      postId: "777888999000",
      kind: "video",
    });
    expect(links[7]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/reel/888999000111/",
      postId: "888999000111",
      kind: "reel",
    });
    expect(links[8]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/reel/999000111222/",
      username: "creatorpage",
      postId: "999000111222",
      kind: "reel",
    });
    expect(links[9]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://fb.watch/v/AbCdEf987/",
      postId: "AbCdEf987",
      kind: "share",
      isShortLink: true,
    });
    expect(links[10]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=123123123123",
      postId: "123123123123",
      kind: "video",
      isShortLink: false,
    });
    expect(links[11]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://fb.gg/v/ShortGgCode/",
      postId: "ShortGgCode",
      kind: "share",
      isShortLink: true,
    });
    expect(links[12]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/share/video/VidShareCode1/",
      postId: "VidShareCode1",
      kind: "share",
      isShortLink: true,
    });
    expect(links[13]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/watch/?v=1010101010",
      postId: "1010101010",
      kind: "video",
    });
    expect(links[14]).toMatchObject({
      platform: "facebook",
      cleanUrl: "https://www.facebook.com/reel/2020202020/",
      postId: "2020202020",
      kind: "reel",
    });
  });

  test("ignores non-post Instagram and Facebook pages (profiles, audio pages, stories, watch home, marketplace, external shims)", () => {
    const content = [
      "https://www.instagram.com/maretacodes/",
      "https://www.instagram.com/reels/",
      "https://www.instagram.com/reels/audio/1234567890/",
      "https://www.instagram.com/stories/maretacodes/1234567890/",
      "https://www.instagram.com/explore/tags/coding/",
      "https://www.facebook.com/IGN",
      "https://www.facebook.com/groups/indonesiagaming/",
      "https://www.facebook.com/watch/",
      "https://www.facebook.com/marketplace/item/123456789/",
      "https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.com%2Fnews",
    ].join("\n");

    expect(detectLinks(content)).toHaveLength(0);
  });

  test("ignores suppressed links wrapped in angle brackets and already-proxied links", () => {
    const content = [
      "<https://x.com/user/status/11111>",
      "https://fixupx.com/user/status/22222",
      "https://fxtwitter.com/user/status/33333",
      "https://vxtwitter.com/user/status/44444",
      "https://tnktok.com/@user/video/55555",
      "https://vxtiktok.com/@user/video/66666",
      "https://tfxktok.com/@user/video/77777",
      "https://oginstagram.com/p/DgsJkWXHUew/",
      "https://d.oginstagram.com/p/DgsJkWXHUew/",
      "https://zzinstagram.com/p/DgsJkWXHUew/",
      "https://kkinstagram.com/p/AAA111/",
      "https://vxinstagram.com/reel/BBB222/",
      "https://ddinstagram.com/p/CCC333/",
      "https://facebed.com/reel/123456/",
      "https://fxfb.com/reel/654321/",
      "https://fxfacebook.com/reel/654321/",
      "https://vxfacebook.com/reel/654321/",
      "<https://vt.tiktok.com/ZS99999/>",
    ].join(" ");

    expect(detectLinks(content)).toHaveLength(0);
  });

  test("detects spoiler-wrapped links and marks spoiler=true", () => {
    const links = detectLinks("hati-hati ||https://x.com/foo/status/987654321?s=20||");
    expect(links).toHaveLength(1);
    expect(links[0]?.spoiler).toBe(true);
    expect(links[0]?.cleanUrl).toBe("https://x.com/foo/status/987654321");
  });

  test("deduplicates identical clean URLs in the same message", () => {
    const content =
      "https://x.com/foo/status/12345?s=20 https://twitter.com/foo/status/12345?s=46";
    const links = detectLinks(content);
    expect(links).toHaveLength(1);
  });

  test("short-circuits plain text without scheme", () => {
    expect(detectLinks("just chatting about x.com and tiktok.com without links")).toEqual([]);
    expect(detectLinks("")).toEqual([]);
  });

  test("strips trailing sentence punctuation from detected URLs", () => {
    expect(detectLinks("look at https://www.instagram.com/p/ABC123.")).toEqual([
      expect.objectContaining({
        platform: "instagram",
        cleanUrl: "https://www.instagram.com/p/ABC123/",
      }),
    ]);

    expect(detectLinks("check https://vt.tiktok.com/ZSj99999!, cool")).toEqual([
      expect.objectContaining({
        platform: "tiktok",
        cleanUrl: "https://vt.tiktok.com/ZSj99999/",
      }),
    ]);

    expect(detectLinks("post https://www.facebook.com/myPage/posts/123456789.")).toEqual([
      expect.objectContaining({
        platform: "facebook",
        cleanUrl: "https://www.facebook.com/myPage/posts/123456789",
      }),
    ]);

    expect(detectLinks("watch https://www.facebook.com/watch/?v=987654321?")).toEqual([
      expect.objectContaining({
        platform: "facebook",
        cleanUrl: "https://www.facebook.com/watch/?v=987654321",
      }),
    ]);

    expect(detectLinks("see https://x.com/alice/status/12345; next: https://x.com/bob/status/67890:")).toEqual([
      expect.objectContaining({
        platform: "x",
        cleanUrl: "https://x.com/alice/status/12345",
      }),
      expect.objectContaining({
        platform: "x",
        cleanUrl: "https://x.com/bob/status/67890",
      }),
    ]);
  });

  test("preserves spoiler detection when URL has trailing punctuation inside spoiler tags", () => {
    const links = detectLinks("||https://vt.tiktok.com/ZSj99999!||");
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({
      platform: "tiktok",
      spoiler: true,
      cleanUrl: "https://vt.tiktok.com/ZSj99999/",
    });
  });

  test("keeps angle-bracket suppression when URL ends with punctuation inside brackets", () => {
    expect(detectLinks("<https://x.com/alice/status/12345.>")).toEqual([]);
  });
});
