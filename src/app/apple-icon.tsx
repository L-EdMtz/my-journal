import { ImageResponse } from "next/og";

export const size = {
  width: 180,
  height: 180,
};
export const contentType = "image/png";

export default function AppleIcon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#EBE4D8",
        }}
      >
        <svg
          width="156"
          height="156"
          viewBox="0 0 64 64"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
        >
          <rect
            x="11"
            y="10"
            width="35"
            height="44"
            rx="5"
            fill="#FCF9F2"
            stroke="#2B241E"
            strokeWidth="2.2"
          />
          <path
            d="M11 15C11 12.2386 13.2386 10 16 10H18.5V54H16C13.2386 54 11 51.7614 11 49V15Z"
            fill="#8F4A32"
          />
          <line
            x1="18.5"
            y1="10.8"
            x2="18.5"
            y2="53.2"
            stroke="#2B241E"
            strokeWidth="1.6"
          />
          <path d="M36 10.5H41V20L38.5 17.8L36 20V10.5Z" fill="#8F4A32" />
          <line
            x1="23"
            y1="24"
            x2="39"
            y2="24"
            stroke="#D7CBB8"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="23"
            y1="31"
            x2="37"
            y2="31"
            stroke="#D7CBB8"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="23"
            y1="38"
            x2="33"
            y2="38"
            stroke="#D7CBB8"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <line
            x1="23"
            y1="45"
            x2="31"
            y2="45"
            stroke="#D7CBB8"
            strokeWidth="2"
            strokeLinecap="round"
          />
          <polygon
            points="50.9,23.1 56.6,27.1 54.3,30.3 48.6,26.3"
            fill="#C97B63"
            stroke="#2B241E"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <polygon
            points="48.6,26.3 54.3,30.3 52.6,32.8 46.9,28.8"
            fill="#D5CBC0"
            stroke="#2B241E"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
          <polygon
            points="46.9,28.8 52.6,32.8 42.9,46.7 37.1,42.7"
            fill="#D99B4E"
            stroke="#2B241E"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <polygon
            points="37.1,42.7 42.9,46.7 35.7,50.9"
            fill="#F2DEC2"
            stroke="#2B241E"
            strokeWidth="1.7"
            strokeLinejoin="round"
          />
          <polygon points="36.3,47.8 38.4,49.3 35.7,50.9" fill="#2B241E" />
        </svg>
      </div>
    ),
    {
      ...size,
    }
  );
}
