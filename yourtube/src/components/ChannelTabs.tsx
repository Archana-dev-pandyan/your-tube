import React, { useState } from "react";
import { Button } from "./ui/button";

const baseTabs = [
  { id: "home", label: "Home" },
  { id: "videos", label: "Videos" },
  { id: "shorts", label: "Shorts" },
  { id: "playlists", label: "Playlists" },
  { id: "community", label: "Community" },
  { id: "about", label: "About" },
];

const ChannelTabs = ({
  activeTab: controlledTab,
  onTabChange,
  isOwner = false,
}: any) => {
  const [internalTab, setInternalTab] = useState("videos");
  const activeTab = controlledTab ?? internalTab;
  const setActiveTab = onTabChange ?? setInternalTab;

  // Only the channel owner sees the Downloads tab
  const tabs = isOwner
    ? [...baseTabs, { id: "downloads", label: "Downloads" }]
    : baseTabs;

  return (
    <div className="border-b px-4">
      <div className="flex gap-8 overflow-x-auto">
        {tabs.map((tab) => (
          <Button
            key={tab.id}
            variant="ghost"
            className={`px-0 py-4 border-b-2 rounded-none ${
              activeTab === tab.id
                ? "border-black text-black"
                : "border-transparent text-gray-600 hover:text-black"
            }`}
            onClick={() => setActiveTab(tab.id)}
          >
            {tab.label}
          </Button>
        ))}
      </div>
    </div>
  );
};

export default ChannelTabs;