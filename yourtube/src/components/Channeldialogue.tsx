
import { useRouter } from "next/router";
import React, {
  ChangeEvent,
  FormEvent,
  useEffect,
  useState,
} from "react";

import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Label } from "./ui/label";
import { Input } from "./ui/input";
import { Textarea } from "./ui/textarea";
import { Button } from "./ui/button";
import axiosInstance from "@/lib/axiosinstance";
import { useUser } from "@/lib/AuthContext";

const Channeldialogue = ({
  isopen,
  onclose,
  channeldata,
  mode,
}: any) => {
  const { user, login } = useUser();
  const router = useRouter();

  const [formData, setFormData] = useState({
  name: "",
  description: "",
  location: "",
});

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (channeldata && mode === "edit") {
  setFormData({
    name: channeldata.channelname || "",
    description: channeldata.description || "",
    location: channeldata.location || user?.location || "",
  });
} else {
  setFormData({
    name: user?.name || "",
    description: "",
    location: user?.location || "",
  });
}
  }, [channeldata, mode, user]);

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handlesubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError("");

    // Check that a user is logged in before accessing their ID.
    if (!user?._id) {
      setError("Please log in before creating or editing your channel.");
      return;
    }

    if (!formData.name.trim()) {
      setError("Please enter a channel name.");
      return;
    }

    try {
      setIsSubmitting(true);

      const payload = {
  channelname: formData.name.trim(),
  description: formData.description,
  location: formData.location.trim(),
};

      const response = await axiosInstance.patch(
        `/user/update/${user._id}`,
        payload
      );

      login(response.data);

      await router.push(`/channel/${user._id}`);

      onclose();
    } catch (err: any) {
      console.error("Channel update failed:", err);
      setError(
        err?.response?.data?.message ||
          "Unable to save your channel. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isopen} onOpenChange={onclose}>
      <DialogContent className="sm:max-w-md md:max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === "create"
              ? "Create your channel"
              : "Edit your channel"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handlesubmit} className="space-y-6">
          <div className="space-y-2">
            <Label htmlFor="name">Channel Name</Label>
            <Input
              id="name"
              name="name"
              value={formData.name}
              onChange={handleChange}
              placeholder="Enter your channel name"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Channel Description</Label>
            <Textarea
              id="description"
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows={4}
              placeholder="Tell viewers about your channel..."
            />
          </div>
          <div className="space-y-2">
  <Label htmlFor="location">Your Location</Label>
  <Input
    id="location"
    name="location"
    value={formData.location}
    onChange={handleChange}
    placeholder="Enter your city, e.g. Mumbai, Maharashtra"
  />
</div>

          {error && (
            <p className="text-sm text-red-500">{error}</p>
          )}

          <DialogFooter className="flex justify-between sm:justify-between">
            <Button
              type="button"
              variant="outline"
              onClick={onclose}
              disabled={isSubmitting}
            >
              Cancel
            </Button>

            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting
                ? "Saving..."
                : mode === "create"
                ? "Create Channel"
                : "Save Changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
};

export default Channeldialogue;
